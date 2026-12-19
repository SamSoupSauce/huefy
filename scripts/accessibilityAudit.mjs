const trackedAccessibilityRoles = new Set([
  "button",
  "textbox",
  "combobox",
  "spinbutton",
  "slider",
  "checkbox",
  "radio",
]);

export const collectTrackedAccessibilityControls = (snapshot) => {
  const entries = [];

  const visit = (node) => {
    if (!node) {
      return;
    }

    if (trackedAccessibilityRoles.has(node.role)) {
      entries.push({
        role: node.role,
        name: node.name ?? "",
        value: node.valueString ?? node.valueNumber ?? "",
        checked: node.checked,
        disabled: node.disabled,
      });
    }

    for (const child of node.children ?? []) {
      visit(child);
    }
  };

  visit(snapshot);
  return entries;
};

export const filterUnnamedAccessibilityControls = (controls) =>
  controls.filter((entry) => entry.name.trim().length === 0);
