const { withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

/**
 * react-native-bluetooth-classic imports BuildConfig, but AGP 9 no longer generates it
 * for library modules unless buildFeatures.buildConfig is enabled. Patch it at prebuild time.
 */
module.exports = function withBluetoothClassicFix(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const file = path.join(
        cfg.modRequest.projectRoot,
        'node_modules', 'react-native-bluetooth-classic', 'android', 'build.gradle',
      );
      if (!fs.existsSync(file)) return cfg;

      let src = fs.readFileSync(file, 'utf8');
      if (!/buildConfig\s+true/.test(src)) {
        src = src.replace(
          /compileOptions\s*\{[\s\S]*?\}/,
          (block) => `${block}\n\n    buildFeatures {\n        buildConfig true\n    }`,
        );
        fs.writeFileSync(file, src);
      }
      return cfg;
    },
  ]);
};
