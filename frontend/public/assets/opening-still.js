// Lays the picture of the river under the page before the app has arrived, so that the opening screen is never empty.
// The same rules as src/components/hero/still.ts, which takes over as soon as it can measure the real words.
// Change the ?v= in index.html together with this file: browsers keep their copy for a year.
(function () {
  var box = document.getElementById('opening-still');
  if (!box) return;
  // only the opening screen shows the river; the address of every other screen has its name after the #,
  // and a link that somebody sent (/?place=sariakandi) opens one of those too
  if (/^#\/?(globe|map|area|compare|review|hydrology|community|ops)(?![^/?])/.test(location.hash) || /[?&](place|tab|area)=/.test(location.search || '')) {
    box.remove();
    return;
  }
  var bangla = false;
  try {
    bangla = localStorage.getItem('hydrolens_lang') === 'bn';
  } catch (e) {
    // no memory in this browser: English
  }
  var clamp = function (least, v, most) {
    return Math.min(most, Math.max(least, v));
  };
  // Where the middle of the button will be: the words above it are as tall as their lines
  function horizon(w, h) {
    var low = h <= 500;
    var title = low ? 36 : w <= 720 ? clamp(38, w * 0.114, 56) : clamp(38, Math.min(w * 0.066, h * 0.15), 96);
    var text = clamp(16, w * 0.014, 20);
    var room = Math.min(600, w - 48);
    var titleHeight = title * (bangla ? 1.3 : 1.02) * Math.ceil((title * (bangla ? 7.08 : 9.8)) / (w - 48));
    var textHeight = text * 1.5 * Math.ceil((text * (bangla && room > 400 ? 61 : 66)) / room);
    var gaps = low ? 8 + 12 : 20 + 34;
    var above = low ? 68 : 0;
    var below = low ? 112 : w > 720 ? 300 : 110;
    var all = titleHeight + textHeight + gaps + 56;
    return ((above + h - below) / 2 + all / 2 - 27) / h;
  }
  function lay() {
    var w = window.innerWidth;
    var h = window.innerHeight;
    var aspect = w / h;
    var still = aspect <= 0.62 ? [1040, 2080, 0.64] : aspect <= 1.1 ? [1440, 1680, 0.63] : [2400, 1600, 0.6];
    var angle = clamp(40, (2 * Math.atan(0.56 / aspect) * 180) / Math.PI, 54);
    var line = clamp(0.3, horizon(w, h), 0.64);
    var height = (still[2] * h) / Math.tan((angle * Math.PI) / 360);
    var width = (height * still[0]) / still[1];
    var img = box.querySelector('img');
    // until now it was hidden: without its place it would be seen to jump
    img.style.cssText = 'visibility:visible;width:' + width + 'px;height:' + height + 'px;left:' + (w - width) / 2 + 'px;top:' + (line * h - height / 2) + 'px';
    box.style.setProperty('--line', line * 100 + '%');
  }
  lay();
  window.addEventListener('resize', lay);
})();
