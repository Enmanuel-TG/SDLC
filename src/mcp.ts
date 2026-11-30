/**
 * MCP server — deferred until CLI path is proven.
 * Run: node --strip-types -e "import('./src/mcp.ts').then(m => m.serveMcp())"
 */
export async function serveMcp(): Promise<void> {
  throw new Error("MCP not implemented in v1 skeleton yet. Use the CLI (sdlc run|review|security).");
}
