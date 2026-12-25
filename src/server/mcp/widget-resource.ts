import type { McpServer } from "@modelcontextprotocol/server";
import { MCP_WIDGET_URI } from "@/shared/mcp-contracts";
import { BRAND_NAME } from "@/shared/brand";

export function registerWidgetResource(server: McpServer) {
  const meta = {
    ui: {
      prefersBorder: true,
      csp: { connectDomains: [], resourceDomains: [] },
    },
    "openai/widgetDescription": `${BRAND_NAME} Search Console performance and Google search results. Users can connect Search Console in ${BRAND_NAME}, inspect results, and send a selection back to the conversation.`,
  };
  server.registerResource(
    `${BRAND_NAME} research`,
    MCP_WIDGET_URI,
    { mimeType: "text/html;profile=mcp-app", _meta: meta },
    async () => {
      const { default: html } = await import("virtual:openseo-mcp-widget");
      return {
        contents: [
          {
            uri: MCP_WIDGET_URI,
            mimeType: "text/html;profile=mcp-app",
            text: html,
            _meta: meta,
          },
        ],
      };
    },
  );
}
