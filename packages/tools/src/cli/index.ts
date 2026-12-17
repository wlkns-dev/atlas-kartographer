/**
 * @module tools/cli
 * The `atlas` command line (ATLAS-015).
 * @since 0.4.0
 */

export { runCli, exitCodeOf, helpText, EXIT, type CliIO } from "./main.js";
export { COMMANDS, type Command, type CommandContext, type Outcome } from "./commands.js";
