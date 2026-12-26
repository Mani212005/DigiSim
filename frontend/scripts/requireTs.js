/**
 * @file requireTs.js
 * @description Lets a plain Node script load the app's TypeScript modules, so that scripts run
 * the shipped solver code. Files are transpiled in memory with the frontend's own compiler.
 */

const fs = require('fs');
const ts = require('typescript');

require.extensions['.ts'] = (module, file) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
    fileName: file,
  });
  module._compile(outputText, file);
};
