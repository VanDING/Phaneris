import { expect, test } from 'bun:test';
import { setupI18n, whenI18nReady, changeAppLanguage } from '../setupI18n';

test('loads detected Chinese before startup language synchronization', async () => {
  const instance = setupI18n([{
    type: 'languageDetector', init() {}, detect() { return 'zh-Hans'; }, cacheUserLanguage() {},
  }]);
  expect(instance.language).toBe('zh-Hans');
  await whenI18nReady();
  expect(instance.hasResourceBundle('zh-Hans', 'translation')).toBe(true);
  expect(instance.resolvedLanguage).toBe('zh-Hans');
  expect(instance.t('newSession.greeting.hello', { name: '小林' })).toBe('你好呀，小林。');
  expect(instance.t('newSession.greeting.listening', { name: '小林' })).toBe('小林，说吧，我在听。');
  expect(instance.t('newSession.greeting.listening', { name: ' ' })).toBe('说吧，我在听。');
  await changeAppLanguage('ja');
  expect(instance.resolvedLanguage).toBe('ja');
  expect(instance.t('newSession.greeting.hello', { name: ' 小林 ' })).toBe('小林さん、ようこそ。');
  expect(instance.t('newSession.greeting.hello', { name: '小林先生' })).toBe('小林先生、ようこそ。');
  expect(instance.t('newSession.greeting.hello', { name: '' })).toBe('ようこそ。');
  await changeAppLanguage('en');
  expect(instance.t('newSession.greeting.hello', { name: 'Kai' })).toBe('Hello, Kai.');
  expect(instance.t('newSession.greeting.hello', { name: '' })).toBe('Hello.');
});
