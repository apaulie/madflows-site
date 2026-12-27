MadFlows marketing site: plain HTML/CSS/JS pages plus a Node build script (`build.js`) that generates the blog into `dist/`.

## Code style
- Declare private fields together at the top of the class.
- Make a value a field only if the object must remember it
  after the method ends.
- Use the smallest scope that lasts as long as the value is
  needed. Loop counters go in the loop; running totals go
  just outside it.
- Initialize with a real value at declaration or in the
  constructor. Avoid null placeholders; if unavoidable,
  comment why.
- Put blank lines between logical blocks and between methods.
- One statement per line. No dense one-liners or nested ternaries.
- Use descriptive variable and method names.
- Run the formatter and linter before calling a task done.

## Formatter and linter
- `npm run format` formats the code with Prettier.
- `npm run format:check` checks formatting without changing files.
- `node --check app.js && node --check build.js` checks both scripts for syntax errors (`node --check` reads only the first file it is given).
- `npm run build` checks that the blog build still works.
