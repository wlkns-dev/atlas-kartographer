/**
 * The agent skill docs/mcp/SKILL.md is the single source of the MCP
 * resource atlas://guide: this renders packages/tools/src/mcp/guide.ts.
 * @since 0.6.0
 */

/** The skill text without its YAML front matter. */
export const skillBody = (skill) => skill.replace(/^---\n[\s\S]*?\n---\n+/, "");

/** TypeScript module exporting the guide (template literal, escaped). */
export function guideModule(skill) {
  const text = skillBody(skill).replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${");
  return `/**
 * @module tools/mcp/guide
 * Agent guide served as atlas://guide. Generated from docs/mcp/SKILL.md by
 * scripts/sync-data.mjs (npm run schemas) – do not edit by hand.
 * @since 0.4.0
 */

export const AGENT_GUIDE = \`${text}\`;
`;
}
