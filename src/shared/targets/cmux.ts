import { toFileBaseName } from "@/shared/infra/fileName";
import type { Theme } from "@/shared/model/models";
import { buildGhosttyFormatConfig } from "@/shared/targets/ghostty";

export const getCmuxFilename = (theme: Theme): string => `${toFileBaseName(theme.name)}-cmux.conf`;

/**
 * Generates a cmux terminal theme configuration from a Huefy Theme.
 * cmux renders through libghostty and consumes Ghostty key=value config syntax.
 */
export const buildCmuxConfig = (theme: Theme): string => buildGhosttyFormatConfig(theme, "cmux");
