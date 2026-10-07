{
  description = "Personal Jira frontend";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";

  outputs = { self, nixpkgs }:
    let
      forAllSystems = nixpkgs.lib.genAttrs [ "x86_64-linux" "aarch64-linux" "x86_64-darwin" "aarch64-darwin" ];
    in {
      devShells = forAllSystems (system:
        let pkgs = nixpkgs.legacyPackages.${system};
        in {
          default = pkgs.mkShell {
            packages = [
              (pkgs.python3.withPackages (ps: [ ps.fastapi ps.uvicorn ps.httpx ps.pytest ps.respx ps.python-dotenv ps.websockets ]))
              pkgs.nodejs
              pkgs.jq
              pkgs.tmux
            ];
          };
        });
    };
}
