// Highlights @fence-begin / @fence-end regions so humans see what agents may not touch.
// Display only: enforcement comes from the snippetfence hooks and CI.
const vscode = require('vscode');

const BEGIN = /@fence-begin\b/;
const END = /@fence-end\b/;

function fencedRanges(doc) {
  const ranges = [];
  let start = -1;
  let reason = '';
  for (let i = 0; i < doc.lineCount; i++) {
    const text = doc.lineAt(i).text;
    if (start < 0 && BEGIN.test(text)) {
      start = i;
      reason = text.split('@fence-begin')[1].replace(/[*/\s"'-]+$/, '').trim();
    } else if (start >= 0 && END.test(text)) {
      ranges.push({ range: new vscode.Range(start, 0, i, text.length), hoverMessage: 'Protected by snippetfence' + (reason ? ': ' + reason : '') });
      start = -1;
    }
  }
  if (start >= 0) ranges.push({ range: new vscode.Range(start, 0, doc.lineCount - 1, 0), hoverMessage: 'Protected by snippetfence (unclosed fence)' });
  return ranges;
}

function activate(context) {
  const decoration = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    backgroundColor: new vscode.ThemeColor('diffEditor.removedLineBackground'),
    overviewRulerColor: new vscode.ThemeColor('editorOverviewRuler.errorForeground'),
    overviewRulerLane: vscode.OverviewRulerLane.Left,
  });
  const refresh = editor => editor && editor.setDecorations(decoration, fencedRanges(editor.document));

  refresh(vscode.window.activeTextEditor);
  context.subscriptions.push(
    decoration,
    vscode.window.onDidChangeActiveTextEditor(refresh),
    vscode.workspace.onDidChangeTextDocument(e => {
      const editor = vscode.window.visibleTextEditors.find(ed => ed.document === e.document);
      refresh(editor);
    })
  );
}

function deactivate() {}

module.exports = { activate, deactivate, fencedRanges };
