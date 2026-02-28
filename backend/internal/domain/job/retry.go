package job

import (
	"math"
	"math/rand/v2"
	"time"
)

const (
	DefaultRetryBaseDelay = 5 * time.Second
	DefaultRetryMaxDelay  = 5 * time.Minute
	DefaultRetryMaxJitter = time.Second
)

type RetryConfig struct {
	BaseDelay time.Duration
	MaxDelay  time.Duration
	MaxJitter time.Duration
}

func DefaultRetryConfig() RetryConfig {
	return RetryConfig{
		BaseDelay: DefaultRetryBaseDelay,
		MaxDelay:  DefaultRetryMaxDelay,
		MaxJitter: DefaultRetryMaxJitter,
	}
}

func ComputeNextRunAt(now time.Time, attempt int) time.Time {
	return ComputeNextRunAtWithConfig(now, attempt, DefaultRetryConfig(), rand.Int64N)
}

func ComputeNextRunAtWithConfig(
	now time.Time,
	attempt int,
	cfg RetryConfig,
	jitterFn func(n int64) int64,
) time.Time {
	if attempt < 0 {
		attempt = 0
	}
	if cfg.BaseDelay <= 0 {
		cfg.BaseDelay = DefaultRetryBaseDelay
	}
	if cfg.MaxDelay <= 0 {
		cfg.MaxDelay = DefaultRetryMaxDelay
	}
	if cfg.MaxJitter <= 0 {
		cfg.MaxJitter = DefaultRetryMaxJitter
	}
	if jitterFn == nil {
		jitterFn = rand.Int64N
	}

	multiplier := math.Pow(2, float64(attempt))
	delay := time.Duration(float64(cfg.BaseDelay) * multiplier)
	if delay > cfg.MaxDelay {
		delay = cfg.MaxDelay
	}

	jitter := time.Duration(jitterFn(int64(cfg.MaxJitter) + 1))
	return now.Add(delay + jitter)
}
