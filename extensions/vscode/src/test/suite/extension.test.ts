import * as vscode from "vscode";
import * as assert from "node:assert";

const waitForExtension = async () => {
  const ext = vscode.extensions.getExtension("huefy.huefy");
  if (!ext) throw new Error("huefy extension not found");
  if (!ext.isActive) await ext.activate();
  return ext;
};

const getCommand = (id: string) => vscode.commands.getCommands().then((cmds) => cmds.includes(id));

suite("Extension contract", () => {
  test("extension activates", async () => {
    const ext = await waitForExtension();
    assert.ok(ext.isActive, "extension should be active");
  });

  test("huefy.openPanel command is registered", async () => {
    const registered = await getCommand("huefy.openPanel");
    assert.ok(registered, "huefy.openPanel should be registered");
  });

  test("huefy.revertAppliedTheme command is registered", async () => {
    const registered = await getCommand("huefy.revertAppliedTheme");
    assert.ok(registered, "huefy.revertAppliedTheme should be registered");
  });

  test("huefy.applyQaFullTheme then revertAppliedTheme roundtrip", async () => {
    await waitForExtension();

    // getConfiguration() is a snapshot; re-read the actual user scope after each command.
    const colors = () =>
      vscode.workspace
        .getConfiguration()
        .inspect<Record<string, string>>("workbench.colorCustomizations")?.globalValue;
    const before = colors();

    try {
      await vscode.commands.executeCommand("huefy.applyQaFullTheme");
      assert.strictEqual(colors()?.["editor.background"], "#2c0000");
    } finally {
      await vscode.commands.executeCommand("huefy.revertAppliedTheme");
    }
    assert.deepStrictEqual(colors(), before);
  });
});
