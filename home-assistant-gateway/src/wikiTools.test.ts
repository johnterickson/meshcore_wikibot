import assert from "node:assert/strict";
import test from "node:test";

test("createWikiTools forwards MCP schemas, arguments, results, and fetched evidence", async () => {
  process.env.GATEWAY_API_KEY ??= "test-gateway-key";
  process.env.LOCALWIKI_MCP_AUTH_TOKEN ??= "test-localwiki-token";
  const { createWikiTools } = await import("./wikiTools.js");
  const inputSchema = {
    type: "object" as const,
    properties: {
      path: { type: "string" },
      section_id: { type: "string", default: "" },
      section_page: { type: "integer", minimum: 1, default: 1 },
    },
    required: ["path"],
    additionalProperties: false,
  };
  const calls: Array<{ name: string; arguments?: Record<string, unknown> }> = [];
  const result = {
    content: "George H. W. Bush was left-handed.",
    next: { section_id: "Other_presidents", section_page: 1 },
  };
  const client = {
    listTools: async () => ({
      tools: [{ name: "wiki_fetch", description: "Fetch an article page.", inputSchema }],
    }),
    callTool: async (request: { name: string; arguments?: Record<string, unknown> }) => {
      calls.push(request);
      return { content: [{ type: "text" as const, text: JSON.stringify(result) }] };
    },
  };
  const evidence: string[] = [];
  const citations: unknown[] = [];

  const tools = await createWikiTools(client, { onEvidence: (value, citation) => {
    evidence.push(value);
    citations.push(citation);
  } });
  assert.equal(tools.length, 1);
  const wikiFetch = tools[0];
  assert.equal(wikiFetch.type, "rawFunction");
  if (wikiFetch.type !== "rawFunction") return;
  assert.deepEqual(wikiFetch.parametersJsonSchema, inputSchema);

  const arguments_ = {
    path: "List_of_left-handed_presidents_of_the_United_States",
    section_id: "Left-handed_presidents_of_the_United_States",
    section_page: 1,
  };
  const returned = await wikiFetch.implementation(arguments_, {
    status: () => undefined,
    warn: () => undefined,
    signal: new AbortController().signal,
    callId: 1,
  });

  assert.deepEqual(calls, [{ name: "wiki_fetch", arguments: arguments_ }]);
  assert.deepEqual(returned, result);
  assert.deepEqual(evidence, [result.content]);
  assert.deepEqual(citations, [arguments_]);
});

test("wiki_fetch does not cite failed or empty evidence and normalizes omitted source defaults", async () => {
  process.env.GATEWAY_API_KEY ??= "test-gateway-key";
  process.env.LOCALWIKI_MCP_AUTH_TOKEN ??= "test-localwiki-token";
  const { createWikiTools } = await import("./wikiTools.js");
  const responses = [
    { isError: true, value: { content: "Failed request." } },
    { isError: false, value: { content: "" } },
    { isError: false, value: { content: "Not evidence.", error: "Unknown section" } },
    { isError: false, value: { content: "Fetched introduction." } },
  ];
  const evidence: unknown[] = [];
  const tools = await createWikiTools({
    listTools: async () => ({ tools: [{ name: "wiki_fetch", inputSchema: { type: "object" as const } }] }),
    callTool: async () => {
      const response = responses.shift();
      assert.ok(response);
      return { isError: response.isError, content: [{ type: "text" as const, text: JSON.stringify(response.value) }] };
    },
  }, { onEvidence: (content, citation) => evidence.push({ content, citation }) });
  const fetch = tools[0];
  assert.equal(fetch.type, "rawFunction");
  if (fetch.type !== "rawFunction") throw new Error("Expected a raw wiki tool");
  for (let index = 0; index < 4; index++) {
    await fetch.implementation({ path: "Article" }, {
      status: () => undefined, warn: () => undefined, signal: new AbortController().signal, callId: index,
    });
  }
  assert.deepEqual(evidence, [{
    content: "Fetched introduction.",
    citation: { path: "Article", section_id: "intro", section_page: 1 },
  }]);
});