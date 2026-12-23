// Shared state between the laptop stage (DOM, scroll) and the laptop scene (inside the canvas).
// There is one laptop on the page, so a module-level object is enough.

export const SCREEN_PX = { w: 880, h: 550 } as const; // console layout size, 16:10 like the display
/** The console is rasterised at this multiple of its layout size (CSS zoom), then mapped down onto
 *  the display, so its text stays crisp on large and high-DPI screens. */
export const SCREEN_SCALE = 2;

export const laptopBus: {
    /** The DOM element mapped onto the display; the scene writes its transform and opacity. */
    screen: HTMLDivElement | null;
    /** 0 = lid at ~25°, 1 = fully open (~105°). Scroll-linked. */
    progress: number;
    /** Mobile / reduced motion: show the laptop open. */
    still: boolean;
} = { screen: null, progress: 0, still: false };
