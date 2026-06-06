import { useEffect, useRef } from 'react';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine } from '@codemirror/view';
import { defaultKeymap } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import { yCollab } from 'y-codemirror.next';
import * as Y from 'yjs';

const theme = EditorView.theme({
  '&': {
    height: '100%',
    fontSize: '14px',
  },
  '.cm-content': {
    fontFamily: '"JetBrains Mono", "Fira Code", monospace',
    padding: '10px',
  },
  '.cm-gutters': {
    backgroundColor: '#1e1e1e',
    color: '#858585',
    border: 'none',
  },
  '.cm-activeLineGutter': {
    backgroundColor: '#2a2d2e',
  },
  '.cm-activeLine': {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
});

export default function CodeEditor({ ydoc, awareness, readonly = false }) {
  const editorRef = useRef(null);
  const viewRef = useRef(null);

  useEffect(() => {
    if (!ydoc || !editorRef.current) return;

    const ytext = ydoc.getText('content');

    const state = EditorState.create({
      doc: ytext.toString(),
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        keymap.of(defaultKeymap),
        javascript(),
        theme,
        EditorView.editable.of(!readonly),
        yCollab(ytext, awareness),
        EditorView.lineWrapping,
        basicSetup,
      ],
    });

    const view = new EditorView({
      state,
      parent: editorRef.current,
    });

    viewRef.current = view;

    return () => {
      view.destroy();
    };
  }, [ydoc, awareness, readonly]);

  return (
    <div 
      ref={editorRef} 
      style={{ 
        height: '100%', 
        width: '100%',
        backgroundColor: '#1e1e1e',
        color: '#d4d4d4',
      }} 
    />
  );
}

const basicSetup = (() => {
  return [
    lineNumbers(),
    highlightActiveLine(),
    keymap.of(defaultKeymap),
  ];
})();
