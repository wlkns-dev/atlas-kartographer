/**
 * Handbook and agent entry points (ATLAS-028): links resolve, embedded
 * examples are the tested files, the CLI tour runs, the MCP client configs
 * start the real server with a project, and every tool is documented.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { copyFile, cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import * as atlas from "atlas-kartographer";
import { COMMANDS, TOOLS, runCli } from "../packages/tools/src/index.js";
import { schnellstart } from "../docs/handbuch/beispiele/schnellstart.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const handbook = join(root, "docs/handbuch");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const pages = readdirSync(handbook)
  .filter((f) => f.endsWith(".md"))
  .map((f) => `docs/handbuch/${f}`);

interface Block {
  lang: string;
  info: string;
  code: string;
}
/** Fenced code blocks of a markdown text (``` only, no nesting). */
function blocks(md: string): Block[] {
  const out: Block[] = [];
  const re = /^```([^\n]*)\n([\s\S]*?)^```$/gm;
  for (let m = re.exec(md); m; m = re.exec(md)) {
    const info = m[1]!.trim();
    out.push({ lang: info.split(/\s+/)[0] ?? "", info, code: m[2]! });
  }
  return out;
}

/** Shell words with single and double quotes (enough for the documented commands). */
function words(line: string): string[] {
  const out: string[] = [];
  const re = /'([^']*)'|"([^"]*)"|(\S+)/g;
  for (let m = re.exec(line); m; m = re.exec(line)) out.push(m[1] ?? m[2] ?? m[3]!);
  return out;
}

describe("handbook", () => {
  it("relative links in the handbook, llms.txt and README resolve", () => {
    const files = [...pages, "llms.txt", "README.md", "examples/integration/README.md", "examples/karibik/README.md"];
    const missing: string[] = [];
    for (const file of files) {
      const text = read(file);
      for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
        const target = m[1]!.split("#")[0]!;
        if (!target || /^[a-z]+:/i.test(target)) continue;
        if (!existsSync(resolve(root, dirname(file), target))) missing.push(`${file} → ${target}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("llms.txt follows the llms.txt layout (title, summary, sections with links)", () => {
    const text = read("llms.txt");
    expect(text.startsWith("# Atlas Kartographer\n\n> ")).toBe(true);
    expect(text.match(/^## /gm)?.length).toBeGreaterThanOrEqual(3);
    expect(text).toContain("](docs/mcp/SKILL.md)");
  });

  it("embeds the tested example files verbatim", () => {
    const page = read("docs/handbuch/03-bibliothek.md");
    for (const file of ["beispiele/schnellstart.mjs", "beispiele/karte.html"]) {
      expect(page, file).toContain(readFileSync(join(handbook, file), "utf8"));
    }
  });

  it("the quick start runs against the Karibik bundle", () => {
    const r = schnellstart(join(root, "examples/karibik/exports/karibik.bundle.json"));
    expect(r.naheHaefen[0]).toBe("ort_port_royal");
    expect(r.naheHaefen).not.toContain("ort_spanish_town"); // inland town, not a port
    const read = atlas.readBundle(readFileSync(join(root, "examples/karibik/exports/karibik.bundle.json"), "utf8"));
    if (!read.ok) throw new Error("bundle");
    const land = read.state.maps.find((m) => m.id === "karibik")!.areas.filter((a) => a.type === "land");
    expect(land.some((a) => atlas.pointInPolygon(r.platz as atlas.Vec2, a.geometry))).toBe(false);
    expect(r.spielstand.maps["karibik"]?.objects?.map((o) => o.id)).toEqual(["schatz"]);
    expect(r.undo).toEqual([{ op: "object.update", map: "karibik", id: "ort_tortuga", set: { label: null } }]);
  });
});

describe("handbook: CLI tour (04-cli.md)", () => {
  let dir = "";
  afterAll(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it("every bash command runs in order and succeeds", async () => {
    dir = await mkdtemp(join(tmpdir(), "atlas-docs-"));
    const known = COMMANDS.map((c) => c.name);
    let ran = 0;
    for (const block of blocks(read("docs/handbuch/04-cli.md"))) {
      const file = /datei=(\S+)/.exec(block.info)?.[1];
      if (file) {
        await mkdir(dirname(join(dir, file)), { recursive: true });
        await writeFile(join(dir, file), block.code);
        continue;
      }
      if (block.lang !== "bash") continue;
      for (const line of block.code.split("\n").filter((l) => l.trim())) {
        const [cmd, ...argv] = words(line);
        expect(cmd, line).toBe("atlas");
        const name = argv.filter((a, i) => !a.startsWith("-") && argv[i - 1] !== "-p").slice(0, 2);
        expect(known.includes(name.join(" ")) || known.includes(name[0]!), line).toBe(true);
        let err = "";
        const code = await runCli(argv, { stdout: () => {}, stderr: (s) => void (err += s), cwd: dir });
        expect(`${line} → ${code} ${err}`).toBe(`${line} → 0 `);
        ran++;
      }
    }
    expect(ran).toBeGreaterThanOrEqual(10);
    expect(existsSync(join(dir, "insel/exports/insel.bundle.json"))).toBe(true);
  });
});

describe("handbook: MCP setup (06-mcp.md)", () => {
  const page = read("docs/handbuch/06-mcp.md");
  const BIN = "/pfad/zu/atlas-kartographer/packages/tools/bin/atlas-mcp.js";

  it("names every MCP tool", () => {
    for (const tool of TOOLS) expect(page, tool.name).toContain(`\`${tool.name}\``);
  });

  it("every JSON config starts the server binary with --project", () => {
    const configs = blocks(page).filter((b) => b.lang === "json");
    expect(configs.length).toBeGreaterThanOrEqual(5);
    for (const b of configs) {
      const doc = JSON.parse(b.code) as { mcpServers: Record<string, { command: string; args: string[] }> };
      const server = doc.mcpServers["atlas"]!;
      expect(server.command).toBe("node");
      expect(server.args[0]).toBe(BIN);
      expect(server.args[1]).toBe("--project");
      expect(server.args).toHaveLength(3);
    }
  });

  it("the TOML config and the add commands pass the same arguments", () => {
    const toml = blocks(page).find((b) => b.lang === "toml")!.code;
    expect(toml).toContain("[mcp_servers.atlas]");
    expect(toml).toContain(`args = ["${BIN}", "--project", "/pfad/zum/kartenprojekt"]`);
    const adds = blocks(page)
      .filter((b) => b.lang === "bash")
      .map((b) => b.code.trim());
    for (const client of ["claude", "codex", "gemini"]) {
      const line = adds.find((l) => l.startsWith(`${client} mcp add`));
      expect(line, client).toBeDefined();
      expect(line!.endsWith(`node ${BIN} --project /pfad/zum/kartenprojekt`), client).toBe(true);
    }
  });

  it("the documented server options exist", async () => {
    const { runMcpServer } = await import("../packages/tools/src/index.js");
    let help = "";
    const sink = { write: (t: string) => ((help += t), true) };
    const code = await runMcpServer(["--help"], { stdout: { write: () => true }, stderr: sink, cwd: root } as never);
    expect(code).toBe(0);
    for (const option of ["--project", "--read-only", "--log-level"]) {
      expect(help).toContain(option);
      expect(page).toContain(option);
    }
  });
});

describe("handbook: control images (07-steuerbilder.md)", () => {
  let dir = "";
  afterAll(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it("every documented command runs on a copy of the Karibik example and prints what the page shows", async () => {
    dir = await mkdtemp(join(tmpdir(), "atlas-docs-027-"));
    await cp(join(root, "examples/karibik"), join(dir, "examples/karibik"), { recursive: true });
    const page = read("docs/handbuch/07-steuerbilder.md");
    const textBlocks = blocks(page).filter((b) => b.lang === "text");
    const lines = textBlocks.flatMap((b) => b.code.split("\n")).filter((l) => l.startsWith("atlas "));
    expect(lines.length).toBeGreaterThanOrEqual(6);
    const outputs: string[] = [];
    for (const line of lines) {
      if (line.includes("gemalt.png") && !existsSync(join(dir, "gemalt.png")))
        await copyFile(join(dir, "land.png"), join(dir, "gemalt.png"));
      let out = "";
      let err = "";
      const code = await runCli(words(line).slice(1), {
        stdout: (s) => void (out += s),
        stderr: (s) => void (err += s),
        cwd: dir,
      });
      expect(`${line} → ${code} ${err}`).toBe(`${line} → 0 `);
      outputs.push(out);
    }
    // The printed output block equals the real output of the first command.
    const shown = textBlocks
      .find((b) => b.code.startsWith("wrote "))!
      .code.trim()
      .split("\n");
    const real = outputs[0]!.trim().split("\n");
    expect(real.map((l, i) => (i === 0 ? l.replace(dir, "…") : l))).toEqual(shown);
  });
});
