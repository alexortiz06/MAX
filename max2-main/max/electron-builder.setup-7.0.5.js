const packageJson = require('./package.json');

module.exports = {
  ...packageJson.build,
  directories: {
    ...packageJson.build.directories,
    output: 'dist-build-7.0.5'
  },
  extraFiles: [
    ...packageJson.build.extraFiles,
    {
      from: 'setup/7.0.5/edition.json',
      to: 'setup-edition.json'
    }
  ],
  extraMetadata: {
    version: '7.0.5'
  },
  publish: null
};
