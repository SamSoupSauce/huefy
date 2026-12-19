const components = new Map([
  ["button", "Button"],
  ["input", "TextField, ColorInputField, SliderField, or FileField"],
  ["select", "SelectField"],
  ["textarea", "TextAreaField"],
]);

export default {
  meta: { name: "shared-ui" },
  rules: {
    "no-native-controls": {
      meta: { schema: [{ enum: ["allow-input"] }] },
      create(context) {
        const allowInput = context.options[0] === "allow-input";
        return {
          JSXElement(node) {
            const tag = node.openingElement.name.name;
            const component = components.get(tag);
            if (!component || (allowInput && tag === "input")) return;
            context.report({
              node,
              message: `Use the shared/ui ${component} component instead of native <${tag}>.`,
            });
          },
        };
      },
    },
  },
};
