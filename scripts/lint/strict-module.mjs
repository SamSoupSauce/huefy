import { parse } from "@babel/parser";

// Oxlint lets files without imports/exports parse as scripts. Huefy's previous
// parser treated TS, TSX, JS and MJS as modules, so keep those strict grammar checks.
export default {
  meta: { name: "huefy-syntax" },
  rules: {
    "strict-module": {
      create(context) {
        return {
          Program(node) {
            if (node.sourceType === "module") return;
            const typescript = /\.tsx?$/.test(context.filename);
            const plugins = typescript ? ["typescript"] : [];
            if (context.filename.endsWith(".tsx")) plugins.push("jsx");
            try {
              parse(context.sourceCode.text, { sourceType: "module", plugins });
            } catch (error) {
              if (error.code !== "BABEL_PARSER_SYNTAX_ERROR") throw error;
              const { line, column } = error.loc;
              context.report({
                loc: { start: { line, column }, end: { line, column: column + 1 } },
                message: error.message,
              });
            }
          },
        };
      },
    },
  },
};
