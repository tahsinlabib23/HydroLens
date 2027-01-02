/**
 * Letters are written in pixels in many places. The reader's text size (100, 115 or 130 %, see src/utils/viewMode.ts)
 * sets the size of the root, so every font size becomes rem here, also inside clamp() and min().
 */
const lettersInRem = {
  postcssPlugin: 'letters-in-rem',
  Declaration(decl) {
    if (decl.prop !== 'font-size' || !decl.value.includes('px')) return;
    decl.value = decl.value.replace(/(\d*\.?\d+)px/g, (_, n) => `${Number((n / 16).toFixed(5))}rem`);
  },
};

export default {
  plugins: [(await import('tailwindcss')).default, lettersInRem, (await import('autoprefixer')).default],
};
