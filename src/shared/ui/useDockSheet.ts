import { useCallback, useLayoutEffect, useRef, useState } from "react";

const defaultInitialFocus = () => "button:not(:disabled), input:not(:disabled)";

/** A disclosure sheet is not modal: only keyboard opening moves focus in,
 * and dismissal restores focus only if it would otherwise be lost. */
export function useDockSheet<Sheet extends string>(
  initialFocus: (sheet: Sheet) => string = defaultInitialFocus,
) {
  const [activeSheet, setActiveSheet] = useState<Sheet | null>(null);
  const regionRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const focusOnOpen = useRef(false);

  const focusContent = useCallback(
    (sheet: Sheet) => {
      if (!focusOnOpen.current || !bodyRef.current) return;
      focusOnOpen.current = false;
      bodyRef.current.querySelector<HTMLElement>(initialFocus(sheet))?.focus();
    },
    [initialFocus],
  );

  const openSheet = useCallback(
    (sheet: Sheet, opener: HTMLElement | null, keyboard: boolean) => {
      openerRef.current = opener;
      focusOnOpen.current = keyboard;
      if (activeSheet === sheet) focusContent(sheet);
      else setActiveSheet(sheet);
    },
    [activeSheet, focusContent],
  );

  const closeSheet = useCallback(() => {
    const opener = openerRef.current;
    const wasInside = regionRef.current?.contains(document.activeElement);
    openerRef.current = null;
    focusOnOpen.current = false;
    setActiveSheet(null);
    if (wasInside && opener?.isConnected) opener.focus();
  }, []);

  useLayoutEffect(() => {
    if (activeSheet) focusContent(activeSheet);
  }, [activeSheet, focusContent]);

  return { activeSheet, regionRef, bodyRef, openSheet, closeSheet };
}
