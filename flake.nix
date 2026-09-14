{
  description = "Personal Jira frontend";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";

  outputs = { self, nixpkgs }:
    let pkgs = nixpkgs.legacyPackages.x86_64-linux;
    in {
      devShells.x86_64-linux.default = pkgs.mkShell {
        packages = [
          (pkgs.python3.withPackages (ps: [ ps.fastapi ps.uvicorn ps.httpx ps.pytest ps.respx ps.python-dotenv ]))
          pkgs.nodejs
          pkgs.jq
        ];
      };
    };
}
