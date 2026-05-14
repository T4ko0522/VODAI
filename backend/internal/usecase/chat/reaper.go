package chat

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	"github.com/T4ko0522/VODAI/backend/internal/infra/miniostore"
)

// expiryTTL is the TTL after which a conversation (and all its messages and
// Storage objects) is purged. Anchored on conversations.last_message_at.
const expiryTTL = 7 * 24 * time.Hour

// reapInterval is how often the reaper goroutine wakes up to scan for
// expired conversations. Sized to amortise scan cost while keeping deletion
// lag well below the day granularity of the TTL.
const reapInterval = 1 * time.Hour

// reapBatch caps how many expired conversations we attempt per tick.
// Repeated ticks make eventual progress when the backlog exceeds this batch
// size.
const reapBatch = 100

// Reaper periodically purges conversations that have been idle for longer
// than expiryTTL or were manually tombstoned. Rows are tombstoned before
// object deletion, so a purge failure can be retried without leaving
// visible conversations that point at deleted Storage bodies.
//
// The first scan runs ~reapInterval after worker start; this is intentional
// so a freshly-restarted worker isn't competing with other startup
// goroutines for the DB. If you need to flush expired rows on demand, run a
// one-shot script that performs the same query.
type Reaper struct {
	convRepo *postgres.ConversationRepository
	msgRepo  *postgres.ChatMessageRepository
	storage  *miniostore.ChatStorage
	log      *slog.Logger
}

// NewReaper constructs a chat expiry reaper.
func NewReaper(
	convRepo *postgres.ConversationRepository,
	msgRepo *postgres.ChatMessageRepository,
	storage *miniostore.ChatStorage,
	log *slog.Logger,
) *Reaper {
	return &Reaper{convRepo: convRepo, msgRepo: msgRepo, storage: storage, log: log}
}

// Run drives the reaper tick loop until ctx is cancelled.
func (r *Reaper) Run(ctx context.Context) {
	ticker := time.NewTicker(reapInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			r.reap(ctx)
		}
	}
}

func (r *Reaper) reap(ctx context.Context) {
	cutoff := time.Now().UTC().Add(-expiryTTL)
	expired, err := r.convRepo.ListExpired(ctx, cutoff, reapBatch)
	if err != nil {
		r.log.Error("list chat purge candidates failed", "error", err, "cutoff", cutoff)
		return
	}
	if len(expired) == 0 {
		return
	}

	purged := 0
	for _, conv := range expired {
		if ctx.Err() != nil {
			return
		}

		if err := r.convRepo.Delete(ctx, conv.ID, conv.UserID); err != nil {
			if errors.Is(err, postgres.ErrNotFound) {
				// Already gone (e.g. another reaper instance or manual
				// delete raced ahead) — count it as purged for telemetry.
				purged++
				continue
			}
			r.log.Error("reaper conversation tombstone failed",
				"error", err, "conversation_id", conv.ID)
			continue
		}

		keys, err := r.msgRepo.StorageKeysByConversation(ctx, conv.ID)
		if err != nil {
			r.log.Error("collect storage keys for reaper failed", "error", err, "conversation_id", conv.ID)
			continue
		}

		storageFailed := false
		for _, key := range keys {
			if err := r.storage.Delete(ctx, key); err != nil {
				r.log.Error("reaper storage delete failed",
					"error", err, "conversation_id", conv.ID, "key", key)
				storageFailed = true
				break
			}
		}
		if storageFailed {
			// Leave the tombstoned conversation row so the next tick retries.
			continue
		}

		if err := r.convRepo.HardDelete(ctx, conv.ID, conv.UserID); err != nil {
			if errors.Is(err, postgres.ErrNotFound) {
				// Already gone (e.g. another reaper instance or manual
				// delete raced ahead) — count it as purged for telemetry.
				purged++
				continue
			}
			r.log.Error("reaper conversation hard delete failed",
				"error", err, "conversation_id", conv.ID)
			continue
		}
		purged++
	}

	r.log.Info("chat expiry reaper tick",
		"cutoff", cutoff,
		"scanned", len(expired),
		"purged", purged,
	)
}
