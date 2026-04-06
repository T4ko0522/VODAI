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
			name:    "single proxy URL",
			content: `"url": "/api/v1/storage/media?key=uploads%2Fuser1%2Fvideo.mp4"`,
			want:    []string{"uploads/user1/video.mp4"},
		},
		{
			name: "multiple proxy URLs",
			content: `"url": "/api/v1/storage/media?key=uploads%2Fa.mp4"
"url": "/api/v1/storage/media?key=uploads%2Fb.png"`,
			want: []string{"uploads/a.mp4", "uploads/b.png"},
		},
		{
			name:    "duplicate keys deduplicated",
			content: `"/api/v1/storage/media?key=same%2Fkey.mp4" "/api/v1/storage/media?key=same%2Fkey.mp4"`,
			want:    []string{"same/key.mp4"},
		},
		{
			name:    "no proxy URLs",
			content: `"url": "https://example.com/video.mp4"`,
			want:    []string{},
		},
		{
			name:    "empty content",
			content: "",
			want:    []string{},
		},
		{
			name:    "unencoded key",
			content: `"/api/v1/storage/media?key=simple-key.mp4"`,
			want:    []string{"simple-key.mp4"},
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
