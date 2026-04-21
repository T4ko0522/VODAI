package renderworker

import (
	"testing"
)

func TestExtractMediaObjectKeys(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name    string
		content string
		want    []string
	}{
		{
			name:    "single file_key URL",
			content: `"url": "artifacts/user1/proj1/files/public/media/video.mp4"`,
			want:    []string{"artifacts/user1/proj1/files/public/media/video.mp4"},
		},
		{
			name: "multiple file_key URLs",
			content: `"url": "artifacts/a/b/files/public/media/a.mp4"
"url": "artifacts/a/b/files/public/media/b.png"`,
			want: []string{"artifacts/a/b/files/public/media/a.mp4", "artifacts/a/b/files/public/media/b.png"},
		},
		{
			name:    "duplicate keys deduplicated",
			content: `"url": "artifacts/same/key.mp4" "url": "artifacts/same/key.mp4"`,
			want:    []string{"artifacts/same/key.mp4"},
		},
		{
			name:    "non-artifacts URL is ignored",
			content: `"url": "https://example.com/video.mp4"`,
			want:    []string{},
		},
		{
			name:    "empty content",
			content: "",
			want:    []string{},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			got := ExtractMediaObjectKeys(tt.content)
			if len(got) != len(tt.want) {
				t.Fatalf("ExtractMediaObjectKeys() returned %d keys, want %d\ngot:  %v\nwant: %v",
					len(got), len(tt.want), got, tt.want)
			}
			for i, key := range got {
				if key != tt.want[i] {
					t.Errorf("key[%d] = %q, want %q", i, key, tt.want[i])
				}
			}
		})
	}
}
