// Default jsdom test environment device locale to Korean ('ko-KR')
// so existing Korean UI test suites simulate a Korean user device,
// while i18n tests explicitly override navigator.language / navigator.languages
// to verify English fallback for all non-Korean device locales.
if (typeof window !== 'undefined' && window.navigator) {
  Object.defineProperty(window.navigator, 'language', {
    value: 'ko-KR',
    configurable: true,
  });
  Object.defineProperty(window.navigator, 'languages', {
    value: ['ko-KR', 'ko'],
    configurable: true,
  });
}
