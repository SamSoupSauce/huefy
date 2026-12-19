import { describe, expect, it } from "vitest";

import {
  collectTrackedAccessibilityControls,
  filterUnnamedAccessibilityControls,
} from "../../../scripts/accessibilityAudit.mjs";

describe("accessibilityAudit helpers", () => {
  it("collects only tracked controls from a nested snapshot", () => {
    const snapshot = {
      role: "WebArea",
      name: "root",
      children: [
        {
          role: "group",
          name: "wrapper",
          children: [
            { role: "textbox", name: "Builder preview", valueString: "Builder preview" },
            { role: "button", name: "Reference" },
            { role: "generic", name: "ignored" },
          ],
        },
      ],
    };

    expect(collectTrackedAccessibilityControls(snapshot)).toEqual([
      {
        role: "textbox",
        name: "Builder preview",
        value: "Builder preview",
        checked: undefined,
        disabled: undefined,
      },
      {
        role: "button",
        name: "Reference",
        value: "",
        checked: undefined,
        disabled: undefined,
      },
    ]);
  });

  it("filters controls that do not expose an accessible name", () => {
    const controls = [
      {
        role: "textbox",
        name: "Builder preview",
        value: "",
        checked: undefined,
        disabled: undefined,
      },
      { role: "combobox", name: "", value: "", checked: undefined, disabled: undefined },
      { role: "slider", name: "  ", value: 42, checked: undefined, disabled: undefined },
    ];

    expect(filterUnnamedAccessibilityControls(controls)).toEqual([
      { role: "combobox", name: "", value: "", checked: undefined, disabled: undefined },
      { role: "slider", name: "  ", value: 42, checked: undefined, disabled: undefined },
    ]);
  });
});
