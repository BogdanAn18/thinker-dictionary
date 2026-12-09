const {
  AndroidConfig,
  withAndroidManifest,
  withGradleProperties,
} = require('expo/config-plugins');

const metaPrefix = 'app.slovnik.dictionary.rustore.';
const propertyName = 'lexicon.rustore.enabled';
const schemes = ['lexicon-rustore-pay', 'lexicon-rustore-sandbox-pay'];

function readBuildConfig() {
  const mode = process.env.LEXICON_RUSTORE_MODE?.trim() || 'unconfigured';
  if (mode === 'unconfigured') return null;
  if (mode !== 'production' && mode !== 'sandbox') {
    throw new Error('LEXICON_RUSTORE_MODE must be production, sandbox or unconfigured.');
  }
  const consoleId = process.env.LEXICON_RUSTORE_CONSOLE_ID?.trim() || '';
  const productId = process.env.LEXICON_RUSTORE_PRODUCT_ID?.trim() || '';
  if (!/^\d{1,20}$/.test(consoleId) || !/^[A-Za-z0-9._-]{1,128}$/.test(productId)) {
    throw new Error('Set LEXICON_RUSTORE_CONSOLE_ID and LEXICON_RUSTORE_PRODUCT_ID for the configured RuStore build.');
  }
  return { mode, consoleId: `id:${consoleId}`, productId: `id:${productId}`, scheme: schemes[mode === 'sandbox' ? 1 : 0] };
}

module.exports = function withRuStorePro(config) {
  const billing = readBuildConfig();
  if (billing?.mode === 'sandbox') {
    const packageName = config.android?.package;
    if (!packageName) throw new Error('Set android.package before enabling RuStore Sandbox.');
    if (!packageName.endsWith('.sandbox')) {
      config.android = { ...config.android, package: `${packageName}.sandbox` };
    }
  }

  config = withGradleProperties(config, mod => {
    mod.modResults = mod.modResults.filter(item => item.type !== 'property' || item.key !== propertyName);
    if (billing) mod.modResults.push({ type: 'property', key: propertyName, value: 'true' });
    return mod;
  });

  return withAndroidManifest(config, mod => {
    const manifest = mod.modResults;
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
    application['meta-data'] = (application['meta-data'] || [])
      .filter(item => !item.$['android:name'].startsWith(metaPrefix));
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(manifest);
    activity['intent-filter'] = (activity['intent-filter'] || [])
      .filter(filter => !filter.data?.some(item => schemes.includes(item.$['android:scheme'])));
    if (!billing) return mod;

    for (const [name, value] of Object.entries(billing)) {
      AndroidConfig.Manifest.addMetaDataItemToMainApplication(application, `${metaPrefix}${name}`, value);
    }
    activity.$['android:launchMode'] = 'singleTask';
    activity['intent-filter'].push({
      action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
      category: ['DEFAULT', 'BROWSABLE'].map(name => ({ $: { 'android:name': `android.intent.category.${name}` } })),
      data: [{ $: { 'android:scheme': billing.scheme } }],
    });
    return mod;
  });
};
