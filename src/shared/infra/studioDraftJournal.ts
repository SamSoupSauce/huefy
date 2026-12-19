import { normalizeHexStrict } from "@/shared/model/hexUtils";
import { cloneTheme, type Theme, type TokenKey } from "@/shared/model/models";
import type { FineTuneRoleKey } from "@/shared/infra/vscode";
import {
  ALL_FINE_TUNE_ROLES,
  MAX_STUDIO_SAVED_VARIANTS,
  cloneVariant,
  cloneVariants,
  isPlainObject,
  validateSavedVariant,
} from "@/shared/infra/studioDraftPayload";
import type { StudioDraftVariant } from "@/shared/infra/vscodeBridge";

type SerializedPendingDelta = {
  roles?: Record<string, string>;
  replacedSource?: boolean;
  addedVariants?: StudioDraftVariant[];
  deletedVariantIds?: string[];
};

const getRoleColorFromTheme = (theme: Theme, role: FineTuneRoleKey): string => {
  if (role.startsWith("ui.")) {
    const uiKey = role.slice(3) as keyof Theme["ui"];
    return theme.ui[uiKey];
  }
  const tokenKey = role.slice(6) as TokenKey;
  return theme.tokens[tokenKey].color;
};

// One window's unacknowledged edits. A receipt acknowledges only generations
// included in its write, so subsequent edits can still be rebased on the host.
export const createStudioDraftJournal = () => {
  const pendingRoleEdits = new Map<FineTuneRoleKey, { color: string; gen: number }>();
  let pendingReplacedSourceGen = 0;
  const pendingAddedVariants = new Map<string, { variant: StudioDraftVariant; gen: number }>();
  const pendingDeletedVariants = new Map<string, number>();

  const hasPendingLocalDelta = (): boolean =>
    pendingRoleEdits.size > 0 ||
    pendingReplacedSourceGen > 0 ||
    pendingAddedVariants.size > 0 ||
    pendingDeletedVariants.size > 0;

  const clearAllPendingLocalDelta = () => {
    pendingRoleEdits.clear();
    pendingReplacedSourceGen = 0;
    pendingAddedVariants.clear();
    pendingDeletedVariants.clear();
  };

  const acknowledgeLocalDeltaUpTo = (ackedGen: number) => {
    for (const [role, entry] of pendingRoleEdits.entries()) {
      if (entry.gen <= ackedGen) {
        pendingRoleEdits.delete(role);
      }
    }
    if (pendingReplacedSourceGen > 0 && pendingReplacedSourceGen <= ackedGen) {
      pendingReplacedSourceGen = 0;
    }
    for (const [id, entry] of pendingAddedVariants.entries()) {
      if (entry.gen <= ackedGen) {
        pendingAddedVariants.delete(id);
      }
    }
    for (const [id, delGen] of pendingDeletedVariants.entries()) {
      if (delGen <= ackedGen) {
        pendingDeletedVariants.delete(id);
      }
    }
  };

  const serializePendingDelta = (): SerializedPendingDelta | undefined => {
    if (!hasPendingLocalDelta()) return undefined;
    const out: SerializedPendingDelta = {};
    if (pendingRoleEdits.size > 0) {
      const roles: Record<string, string> = {};
      for (const [role, entry] of pendingRoleEdits.entries()) {
        roles[role] = entry.color;
      }
      out.roles = roles;
    }
    if (pendingReplacedSourceGen > 0) {
      out.replacedSource = true;
    }
    if (pendingAddedVariants.size > 0) {
      const ordered = Array.from(pendingAddedVariants.values())
        .sort((a, b) => b.gen - a.gen)
        .map((entry) => entry.variant);
      out.addedVariants = cloneVariants(ordered);
    }
    if (pendingDeletedVariants.size > 0) {
      out.deletedVariantIds = Array.from(pendingDeletedVariants.keys());
    }
    return out;
  };

  const rebaseVariantsOntoHost = (
    hostVariants: StudioDraftVariant[] | undefined,
  ): { variants: StudioDraftVariant[]; overflowedLocalVariants: StudioDraftVariant[] } => {
    const remainingHost: StudioDraftVariant[] = [];
    const hostIndexById = new Map<string, number>();
    if (hostVariants) {
      for (const variant of cloneVariants(hostVariants)) {
        if (pendingDeletedVariants.has(variant.id)) continue;
        hostIndexById.set(variant.id, remainingHost.length);
        remainingHost.push(variant);
      }
    }

    const newLocalVariants: StudioDraftVariant[] = [];
    const overflowedLocalVariants: StudioDraftVariant[] = [];
    const orderedAdded = Array.from(pendingAddedVariants.values()).sort((a, b) => b.gen - a.gen);
    for (const entry of orderedAdded) {
      if (pendingDeletedVariants.has(entry.variant.id)) continue;
      const cloned = cloneVariant(entry.variant);
      const existingIdx = hostIndexById.get(cloned.id);
      if (existingIdx !== undefined) {
        remainingHost[existingIdx] = cloned;
      } else if (newLocalVariants.length + remainingHost.length < MAX_STUDIO_SAVED_VARIANTS) {
        newLocalVariants.push(cloned);
      } else {
        // Never silently evict an existing persisted variant from another window when at capacity.
        overflowedLocalVariants.push(cloned);
        pendingAddedVariants.delete(entry.variant.id);
      }
    }

    return {
      variants: [...newLocalVariants, ...remainingHost].slice(0, MAX_STUDIO_SAVED_VARIANTS),
      overflowedLocalVariants,
    };
  };

  const replayPendingRoleEditsOntoTheme = (baseTheme: Theme): Theme => {
    const next = cloneTheme(baseTheme);
    for (const [role, entry] of pendingRoleEdits.entries()) {
      if (role.startsWith("ui.")) {
        const uiKey = role.slice(3) as keyof Theme["ui"];
        next.ui[uiKey] = entry.color;
      } else if (role.startsWith("token.")) {
        const tokenKey = role.slice(6) as TokenKey;
        next.tokens[tokenKey] = {
          ...next.tokens[tokenKey],
          color: entry.color,
        };
      }
    }
    return next;
  };

  const restoreCachedDelta = (rawDelta: Record<string, unknown>, deltaGen: number): boolean => {
    let restoredAnyDelta = false;
    if (isPlainObject(rawDelta.roles)) {
      const validRoleSet = new Set<string>(ALL_FINE_TUNE_ROLES);
      for (const [role, rawColor] of Object.entries(rawDelta.roles)) {
        if (!validRoleSet.has(role) || typeof rawColor !== "string") continue;
        const normalized = normalizeHexStrict(rawColor);
        if (!normalized) continue;
        pendingRoleEdits.set(role as FineTuneRoleKey, {
          color: normalized,
          gen: deltaGen,
        });
        restoredAnyDelta = true;
      }
    }
    if (rawDelta.replacedSource === true) {
      pendingReplacedSourceGen = deltaGen;
      restoredAnyDelta = true;
    }
    if (Array.isArray(rawDelta.addedVariants)) {
      for (const candidate of rawDelta.addedVariants) {
        const valid = validateSavedVariant(candidate);
        if (!valid) continue;
        pendingAddedVariants.set(valid.id, { variant: valid, gen: deltaGen });
        restoredAnyDelta = true;
      }
    }
    if (Array.isArray(rawDelta.deletedVariantIds)) {
      for (const candidate of rawDelta.deletedVariantIds) {
        if (typeof candidate !== "string" || candidate.trim().length === 0) continue;
        pendingDeletedVariants.set(candidate, deltaGen);
        restoredAnyDelta = true;
      }
    }
    return restoredAnyDelta;
  };

  return {
    hasPending: hasPendingLocalDelta,
    clear: clearAllPendingLocalDelta,
    acknowledgeUpTo: acknowledgeLocalDeltaUpTo,
    serialize: serializePendingDelta,
    rebaseVariants: rebaseVariantsOntoHost,
    replayRoles: replayPendingRoleEditsOntoTheme,
    restoreCachedDelta,
    hasReplacement: () => pendingReplacedSourceGen > 0,
    roleKeys: () => pendingRoleEdits.keys(),
    deletedVariantIds: () => [...pendingDeletedVariants.keys()].slice(-MAX_STUDIO_SAVED_VARIANTS),
    recordRoleEdits(theme: Theme, roles: readonly FineTuneRoleKey[], gen: number) {
      for (const role of roles) {
        pendingRoleEdits.set(role, { color: getRoleColorFromTheme(theme, role), gen });
      }
    },
    recordSourceReplacement(gen: number) {
      pendingReplacedSourceGen = gen;
      pendingRoleEdits.clear();
    },
    recordVariantAdded(variant: StudioDraftVariant, gen: number) {
      pendingDeletedVariants.delete(variant.id);
      pendingAddedVariants.set(variant.id, { variant: cloneVariant(variant), gen });
    },
    recordVariantDeleted(id: string, gen: number) {
      pendingAddedVariants.delete(id);
      pendingDeletedVariants.set(id, gen);
    },
  };
};
