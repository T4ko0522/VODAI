{
  # VODAI 開発環境 — mise.toml の代替 (NixOS ネイティブのツールチェーンを提供)
  #
  # 使い方:
  #   nix develop          # 開発シェルに入る (node / pnpm / go / python / uv / just / golangci-lint)
  #   nix develop -c <cmd> # シェルに入らず単発コマンドを実行
  #
  # direnv 併用時は `echo "use flake" > .envrc && direnv allow` で自動有効化できる。
  description = "VODAI dev environment (mise.toml の代替)";

  inputs = {
    # NixOS 26.05 (unstable 系) に合わせる。mise.toml のバージョンに最も近いものが取れる。
    nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";
  };

  outputs = { self, nixpkgs }:
    let
      systems = [ "x86_64-linux" "aarch64-linux" "x86_64-darwin" "aarch64-darwin" ];
      # Node 20 は nixpkgs 上 EOL (insecure) 扱いだが、本プロジェクトは Node 20 系
      # (mise.toml / frontend/.node-version = 20.19.0) を前提とするため明示的に許可する。
      forAllSystems = f: nixpkgs.lib.genAttrs systems (system:
        f (import nixpkgs {
          inherit system;
          config.allowInsecurePredicate = pkg:
            nixpkgs.lib.hasPrefix "nodejs" (nixpkgs.lib.getName pkg);
        }));
    in
    {
      devShells = forAllSystems (pkgs: {
        default = pkgs.mkShell {
          # mise.toml と対応するツールチェーン:
          #   node 20 / pnpm 10 / go 1.25 / python 3.12 / uv / just / golangci-lint
          packages = with pkgs; [
            nodejs_20
            pnpm_10
            go_1_25
            python312
            uv
            just
            golangci-lint
          ];

          shellHook = ''
            # GOPATH がシステム全体で /go (書き込み不可) に固定されているためローカルへ退避する。
            export GOPATH="$HOME/go"
            export PATH="$GOPATH/bin:$PATH"

            # uv が独自にダウンロードする汎用 Linux ビルドの Python は NixOS の動的リンカで
            # 動かない。nixpkgs が提供する python3.12 を使わせる。
            export UV_PYTHON_PREFERENCE="only-system"
            export UV_PYTHON="${pkgs.python312}/bin/python3.12"

            # PyPI の汎用 Linux wheel (torch / torchaudio / transformers 等) は libstdc++ 等を
            # 見つけられず import に失敗する。nixpkgs のランタイムライブラリと、CUDA 利用時に
            # 必要な GPU ドライバ (/run/opengl-driver/lib) を探索パスに追加する。
            export LD_LIBRARY_PATH="${pkgs.lib.makeLibraryPath [ pkgs.stdenv.cc.cc.lib pkgs.zlib ]}:/run/opengl-driver/lib''${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"

            # バナーは対話シェル (nix develop) のときだけ出す。
            # `nix develop -c <cmd>` のスクリプト実行では出力を汚さない。
            if [[ $- == *i* ]]; then
              echo "VODAI dev shell ready:"
              echo "  node   $(node --version)"
              echo "  pnpm   $(pnpm --version)"
              echo "  go     $(go version | cut -d' ' -f3)"
              echo "  python $(python3 --version | cut -d' ' -f2)"
              echo "  uv     $(uv --version | cut -d' ' -f3)"
            fi
          '';
        };
      });
    };
}
