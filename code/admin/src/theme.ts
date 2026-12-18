import { createTheme, Notification, type CSSVariablesResolver, type MantineColorsTuple } from '@mantine/core';
import { t } from './i18n/en';

/**
 * The one place where colours are written (roadmap A-3.4). The two families are the mobile app's: dark green ("teal", the
 * driver) and light green (the passenger). The dashboard is the staff tool, so it uses the dark green as its main colour.
 */
const teal: MantineColorsTuple = ['#E6F4F1', '#C9E6E0', '#A3D4CA', '#78BEB0', '#4DA595', '#278B7B', '#0B6F61', '#004F45', '#003D36', '#002B26'];
const green: MantineColorsTuple = ['#EEF7EF', '#E5F7E8', '#C6EBCB', '#9BDBA5', '#6CC87A', '#3FB154', '#1F9A38', '#006E21', '#005519', '#003D12'];

/**
 * Mantine's "dimmed" grey is about 3.5:1 on white, below the 4.5:1 that WCAG 2.2 AA asks for (found by axe in a real browser). The
 * dashboard's secondary text uses the darker grey, about 7.7:1.
 */
export const cssVariablesResolver: CSSVariablesResolver = () => ({
  variables: {},
  light: { '--mantine-color-dimmed': 'var(--mantine-color-gray-7)' },
  dark: {},
});

// Mantine's red at the shades used for text and filled buttons (6 and 7) is 3.9 to 4.2:1 on white; these are 5.9:1 and 8.5:1.
const red: MantineColorsTuple = ['#FFF5F5', '#FFE3E3', '#FFC9C9', '#FFA8A8', '#FF8787', '#E03131', '#C92A2A', '#A61E1E', '#8C1A1A', '#701414'];

export const theme = createTheme({
  primaryColor: 'teal',
  primaryShade: 7,
  colors: { teal, green, red },
  fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  headings: { fontWeight: '700' },
  defaultRadius: 'md',
  focusRing: 'auto',
  // someone who asked their system for less motion gets no animations (WCAG 2.2, 2.3.3)
  respectReducedMotion: true,
  components: {
    // the close button of every toast gets a name, so a screen reader does not announce a bare "button" (roadmap A-3.3)
    Notification: Notification.extend({ defaultProps: { closeButtonProps: { 'aria-label': t.dialog.closeNotification } } }),
  },
});
