const fs = require("node:fs");
const { jslint } = require("@jslint-org/jslint");

// The JSLint CLI accepts just one path and treats Node-RED HTML templates
// as JavaScript. Check every runtime .js file with the same options.
const options = {
  node: true,
  long: true,
  nomen: true,
  this: true,
  unordered: true,
  white: true,
};
for (const file of fs
  .readdirSync("tak")
  .filter((name) => name.endsWith(".js"))) {
  const source = fs.readFileSync("tak/" + file, "utf8");
  for (const warning of jslint(source, options).warnings) {
    console.error(file + ": " + warning.formatted_message);
    process.exitCode = 1;
  }
}
