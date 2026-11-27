import { rawFunctionTool, type Tool } from "@lmstudio/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { config } from "./config.js";
import type { ResearchCitation } from "./researchTool.js";

type WikiClient = Pick<Client, "listTools" | "callTool">;

function resultText(result: Awaited<ReturnType<Client["callTool"]>>): string {
  const content = Array.isArray(result.content) ? result.content : [];
  const texts = (content as Array<{ type: string; text?: string }>)
    .filter(item => item.type === "text" && item.text)
    .map(item => item.text as string);
  return texts.length > 0 ? texts.join("\n") : JSON.stringify(result);
}

async function callMcp(
  client: WikiClient,
  name: string,
  arguments_: Record<string, unknown>,
  logContext: Record<string, unknown>,
) {
  console.info(JSON.stringify({ event: "wiki_tool_call", ...logContext, name, arguments: arguments_ }));
  const result = await client.callTool({ name, arguments: arguments_ });
  const text = resultText(result);
  console.info(JSON.stringify({ event: "wiki_tool_result", ...logContext, name, characters: text.length, isError: result.isError === true }));
  if (result.isError) return { error: text };
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(`${name} returned a non-object JSON result`);
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new Error(`${name} returned invalid JSON`);
  }
}

export async function connectLocalWiki(): Promise<{
  client: Client;
  transport: StreamableHTTPClientTransport;
}> {
  const client = new Client({ name: "home-assistant-lmstudio-gateway", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(config.localWikiMcpUrl), {
    requestInit: {
      headers: { Authorization: `Bearer ${config.localWikiMcpAuthToken}` },
    },
  });
  await client.connect(transport);
  return { client, transport };
}

export async function createWikiTools(
  client: WikiClient,
  options: {
    onEvidence?: (content: string, citation: ResearchCitation) => void;
    logContext?: Record<string, unknown>;
  } = {},
): Promise<Tool[]> {
  const { tools } = await client.listTools();
  return tools.map(definition => rawFunctionTool({
    name: definition.name,
    description: definition.description ?? definition.name,
    parametersJsonSchema: definition.inputSchema,
    implementation: async arguments_ => {
      const parsed = await callMcp(client, definition.name, arguments_, options.logContext ?? {});
      if (definition.name === "wiki_fetch" && typeof parsed.content === "string" && parsed.content.length > 0 && !parsed.error) {
        const path = arguments_.path;
        const section = arguments_.section_id;
        const page = arguments_.section_page ?? 1;
        if (typeof path !== "string" || !path || (section !== undefined && typeof section !== "string")
          || typeof page !== "number" || !Number.isInteger(page) || page < 1) {
          throw new Error("wiki_fetch returned evidence without valid source arguments");
        }
        options.onEvidence?.(parsed.content, {
          path,
          section_id: !section || section === "1" ? "intro" : section,
          section_page: page,
        });
      }
      return parsed;
    },
  }));
}