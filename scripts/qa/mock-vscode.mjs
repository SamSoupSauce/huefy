export const createMockVsCodeExtensionInitScript = () => () => {
  const installedThemes = [
    {
      id: "vscode.theme-defaults::Default Dark Modern",
      label: "Default Dark Modern",
      uiTheme: "vs-dark",
      extensionId: "vscode.theme-defaults",
      extensionName: "Built-in Themes",
      isActive: true,
      preview: {
        kind: "dark",
        bg: "#1f1f1f",
        fg: "#cccccc",
        keyword: "#569cd6",
        function: "#dcdcaa",
        string: "#ce9178",
        number: "#b5cea8",
        comment: "#6a9955",
        type: "#4ec9b0",
        variable: "#9cdcfe",
        operator: "#d4d4d4",
        property: "#9cdcfe",
        error: "#f44747",
        rolesFound: 14,
      },
    },
    {
      id: "dracula-theme.theme-dracula::Dracula Official",
      label: "Dracula Official",
      uiTheme: "vs-dark",
      extensionId: "dracula-theme.theme-dracula",
      extensionName: "Dracula Theme",
      isActive: false,
      preview: {
        kind: "dark",
        bg: "#282a36",
        fg: "#f8f8f2",
        keyword: "#ff79c6",
        function: "#50fa7b",
        string: "#f1fa8c",
        number: "#bd93f9",
        comment: "#6272a4",
        type: "#8be9fd",
        variable: "#f8f8f2",
        operator: "#ff79c6",
        property: "#8be9fd",
        error: "#ff5555",
        rolesFound: 14,
      },
    },
    {
      id: "zhuangtongfa.material-theme::One Dark Pro",
      label: "One Dark Pro",
      uiTheme: "vs-dark",
      extensionId: "zhuangtongfa.material-theme",
      extensionName: "One Dark Pro",
      isActive: false,
      preview: {
        kind: "dark",
        bg: "#282c34",
        fg: "#abb2bf",
        keyword: "#c678dd",
        function: "#61afef",
        string: "#98c379",
        number: "#d19a66",
        comment: "#7f848e",
        type: "#e5c07b",
        variable: "#e06c75",
        operator: "#56b6c2",
        property: "#e06c75",
        error: "#f44747",
        rolesFound: 14,
      },
    },
    {
      id: "enkia.tokyo-night::Tokyo Night",
      label: "Tokyo Night",
      uiTheme: "vs-dark",
      extensionId: "enkia.tokyo-night",
      extensionName: "Tokyo Night",
      isActive: false,
      preview: {
        kind: "dark",
        bg: "#1a1b26",
        fg: "#c0caf5",
        keyword: "#bb9af7",
        function: "#7aa2f7",
        string: "#9ece6a",
        number: "#ff9e64",
        comment: "#565f89",
        type: "#2ac3de",
        variable: "#c0caf5",
        operator: "#89ddff",
        property: "#73daca",
        error: "#f7768e",
        rolesFound: 14,
      },
    },
    {
      id: "arcticicestudio.nord-visual-studio-code::Nord",
      label: "Nord",
      uiTheme: "vs-dark",
      extensionId: "arcticicestudio.nord-visual-studio-code",
      extensionName: "Nord",
      isActive: false,
      preview: {
        kind: "dark",
        bg: "#2e3440",
        fg: "#d8dee9",
        keyword: "#81a1c1",
        function: "#88c0d0",
        string: "#a3be8c",
        number: "#b48ead",
        comment: "#616e88",
        type: "#8fbcbb",
        variable: "#d8dee9",
        operator: "#81a1c1",
        property: "#88c0d0",
        error: "#bf616a",
        rolesFound: 14,
      },
    },
    {
      id: "github.github-vscode-theme::GitHub Light Default",
      label: "GitHub Light Default",
      uiTheme: "vs",
      extensionId: "github.github-vscode-theme",
      extensionName: "GitHub Theme",
      isActive: false,
      preview: {
        kind: "light",
        bg: "#ffffff",
        fg: "#24292f",
        keyword: "#cf222e",
        function: "#8250df",
        string: "#0a3069",
        number: "#0550ae",
        comment: "#6e7781",
        type: "#953800",
        variable: "#24292f",
        operator: "#0550ae",
        property: "#0550ae",
        error: "#a40e26",
        rolesFound: 14,
      },
    },
  ];

  const makeSnapshot = (name, bg, fg, sel, line, kw, fn, str, num, cmt, typ, err) => ({
    name,
    colors: {
      "editor.background": bg,
      "editor.foreground": fg,
      "editor.selectionBackground": sel,
      "editor.lineHighlightBackground": line,
    },
    tokenColors: [
      { scope: ["keyword"], settings: { foreground: kw } },
      { scope: ["entity.name.function"], settings: { foreground: fn } },
      { scope: ["string"], settings: { foreground: str } },
      { scope: ["constant.numeric"], settings: { foreground: num } },
      { scope: ["comment"], settings: { foreground: cmt } },
      { scope: ["entity.name.type"], settings: { foreground: typ } },
      { scope: ["variable"], settings: { foreground: fg } },
      { scope: ["keyword.operator"], settings: { foreground: kw } },
      { scope: ["variable.other.property"], settings: { foreground: fg } },
      { scope: ["invalid"], settings: { foreground: err } },
    ],
  });

  const snapshotsById = {
    "vscode.theme-defaults::Default Dark Modern": makeSnapshot(
      "Default Dark Modern",
      "#1f1f1f",
      "#cccccc",
      "#264f78",
      "#282828",
      "#569cd6",
      "#dcdcaa",
      "#ce9178",
      "#b5cea8",
      "#6a9955",
      "#4ec9b0",
      "#f44747",
    ),
    "dracula-theme.theme-dracula::Dracula Official": makeSnapshot(
      "Dracula Official",
      "#282a36",
      "#f8f8f2",
      "#44475a",
      "#44475a",
      "#ff79c6",
      "#50fa7b",
      "#f1fa8c",
      "#bd93f9",
      "#6272a4",
      "#8be9fd",
      "#ff5555",
    ),
    "zhuangtongfa.material-theme::One Dark Pro": makeSnapshot(
      "One Dark Pro",
      "#282c34",
      "#abb2bf",
      "#3e4451",
      "#2c313c",
      "#c678dd",
      "#61afef",
      "#98c379",
      "#d19a66",
      "#5c6370",
      "#e5c07b",
      "#e06c75",
    ),
    "enkia.tokyo-night::Tokyo Night": makeSnapshot(
      "Tokyo Night",
      "#1a1b26",
      "#a9b1d6",
      "#283457",
      "#24283b",
      "#9d7cd8",
      "#7aa2f7",
      "#9ece6a",
      "#ff9e64",
      "#565f89",
      "#2ac3de",
      "#f7768e",
    ),
    "arcticicestudio.nord-visual-studio-code::Nord": makeSnapshot(
      "Nord",
      "#2e3440",
      "#d8dee9",
      "#434c5e",
      "#3b4252",
      "#81a1c1",
      "#88c0d0",
      "#a3be8c",
      "#b48ead",
      "#616e88",
      "#8fbcbb",
      "#bf616a",
    ),
    "github.github-vscode-theme::GitHub Light Default": makeSnapshot(
      "GitHub Light Default",
      "#ffffff",
      "#1f2328",
      "#ddf4ff",
      "#f6f8fa",
      "#cf222e",
      "#8250df",
      "#0a3069",
      "#0550ae",
      "#6e7781",
      "#953800",
      "#d1242f",
    ),
  };

  let persistedState = {};
  const emit = (payload) => {
    window.setTimeout(() => {
      window.dispatchEvent(new MessageEvent("message", { data: payload }));
    }, 10);
  };

  window.__huefyMockVsCodeMessages = [];
  window.acquireVsCodeApi = () => ({
    getState: () => persistedState,
    setState: (next) => {
      persistedState = next;
      return persistedState;
    },
    postMessage: (msg) => {
      window.__huefyMockVsCodeMessages.push(msg);
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "request-studio-draft") {
        emit({
          type: "studio-draft-state",
          requestId: msg.requestId,
          ok: true,
          draft: null,
          hasAppliedState: false,
        });
      } else if (msg.type === "list-installed-themes") {
        const options = window.__huefyMockInstalledThemeOptions;
        const respond = (response) => {
          if (options?.hold)
            options.release = () => {
              options.release = undefined;
              emit(response);
            };
          else emit(response);
        };
        if (options?.failNext) {
          options.failNext = false;
          respond({
            type: "installed-themes",
            requestId: msg.requestId,
            themes: [],
            error: "Fixture: could not read installed themes",
          });
        } else {
          respond({
            type: "installed-themes",
            requestId: msg.requestId,
            activeThemeLabel: "Default Dark Modern",
            themes: installedThemes,
          });
        }
      } else if (msg.type === "load-installed-theme") {
        const snapshot =
          snapshotsById[msg.themeId] ?? snapshotsById["vscode.theme-defaults::Default Dark Modern"];
        emit({
          type: "current-theme-snapshot",
          requestId: msg.requestId,
          themeId: msg.themeId,
          payload: snapshot,
        });
      } else if (msg.type === "request-current-theme-snapshot") {
        emit({
          type: "current-theme-snapshot",
          requestId: msg.requestId,
          payload: snapshotsById["vscode.theme-defaults::Default Dark Modern"],
        });
      } else if (msg.type === "save-studio-draft") {
        emit({ type: "studio-draft-result", requestId: msg.requestId, ok: true });
      } else if (msg.type === "apply-theme") {
        emit({
          type: "apply-result",
          requestId: msg.requestId,
          ok: true,
          appliedAt: Date.now(),
          colorsOnly: msg.colorsOnly,
          live: msg.live,
        });
      } else if (msg.type === "revert-theme") {
        emit({
          type: "revert-result",
          requestId: msg.requestId,
          ok: true,
          revertedAt: Date.now(),
        });
      } else if (msg.type === "copy-text") {
        emit({ type: "copy-text-result", requestId: msg.requestId, ok: true });
      }
    },
  });
};
