export type ViewColumnIntent = "one" | "beside";

export type PanelPreOpenLayoutActions = {
  joinAllGroups: boolean;
  closeAllEditors: boolean;
  closePrimarySideBar: boolean;
  closeAuxiliaryBar: boolean;
  closePanel: boolean;
};

export const resolvePanelColumnIntent = ({
  hasActiveTextEditor,
  immersive,
}: {
  hasActiveTextEditor: boolean;
  immersive: boolean;
}): ViewColumnIntent => {
  if (immersive) return "one";
  return hasActiveTextEditor ? "beside" : "one";
};

export const resolvePanelPreOpenLayoutActions = ({
  immersive,
}: {
  immersive: boolean;
}): PanelPreOpenLayoutActions => ({
  joinAllGroups: immersive,
  closeAllEditors: immersive,
  closePrimarySideBar: immersive,
  closeAuxiliaryBar: immersive,
  closePanel: immersive,
});
