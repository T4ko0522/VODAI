package postgres

import "testing"

// rawOrNil must return string (not []byte): pgx sends []byte with the bytea
// OID, which makes `COALESCE($6, '{}'::jsonb)` fail with SQLSTATE 22P02
// (invalid input syntax for type json).
func TestRawOrNil(t *testing.T) {
	t.Parallel()

	t.Run("empty diff becomes nil", func(t *testing.T) {
		t.Parallel()
		if got := rawOrNil(nil); got != nil {
			t.Fatalf("rawOrNil(nil) = %v, want nil", got)
		}
		if got := rawOrNil([]byte{}); got != nil {
			t.Fatalf("rawOrNil([]byte{}) = %v, want nil", got)
		}
	})

	t.Run("non-empty diff is sent as string for jsonb cast", func(t *testing.T) {
		t.Parallel()
		got := rawOrNil([]byte(`{"title":"x"}`))
		s, ok := got.(string)
		if !ok {
			t.Fatalf("rawOrNil returned %T, want string (bytea OID breaks jsonb cast)", got)
		}
		if s != `{"title":"x"}` {
			t.Fatalf("rawOrNil = %q, want %q", s, `{"title":"x"}`)
		}
	})
}
