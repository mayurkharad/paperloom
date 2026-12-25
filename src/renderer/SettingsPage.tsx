import { useEffect, useState } from 'react';
import { ExternalLink, FolderOpen } from 'lucide-react';
import { call } from './api';
import { useApp } from './context';
import { ocrName } from './tools/languages';
import { Mark } from './ui/icons';
import { Button, Choice, Field, Group, Segmented, toast } from './ui/kit';

export function SettingsPage() {
  const app = useApp(),
    s = app.settings,
    mac = app.platform === 'darwin';
  const [key, setKey] = useState('');
  const [langs, setLangs] = useState<string[]>([]);
  useEffect(() => {
    call<string[]>('ocr-installed')
      .then(setLangs)
      .catch(() => {});
  }, []);
  return (
    <div className="settings">
      <div>
        <h1>Settings</h1>
        <section>
          <h2>Appearance</h2>
          <Segmented
            label="Theme"
            value={s.theme}
            onChange={(theme) => app.save({ theme })}
            options={[
              { value: 'system', label: 'Same as system' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
          />
        </section>
        <section>
          <h2>Saving</h2>
          <Choice
            label="Where finished files go"
            value={s.saveMode}
            onChange={(saveMode) => app.save({ saveMode })}
            options={[
              { value: 'beside', title: 'Next to the original file' },
              { value: 'folder', title: 'Always in one folder', text: s.saveFolder },
            ]}
          />
          <Button
            icon={<FolderOpen size={15} />}
            onClick={async () => {
              const d = await call<string | null>('pick-folder');
              if (d) app.save({ saveFolder: d, saveMode: 'folder' });
            }}
          >
            Choose folder
          </Button>
          <p className="fhint">
            Paperloom never replaces a file that already exists. If the name is taken, it adds a number.
          </p>
        </section>
        <section>
          <h2>Open PDFs with Paperloom</h2>
          <p>Double-click any PDF and it opens here.</p>
          <Button icon={<ExternalLink size={15} />} onClick={() => call('default-app')}>
            {mac ? 'Show me how' : 'Open Windows settings'}
          </Button>
          <p className="fhint">
            {mac
              ? 'In Finder, select a PDF, press ⌘I, choose Paperloom under “Open with”, then click “Change All”.'
              : 'In the window that opens, click .pdf and choose Paperloom. If Paperloom is not shown there, search for .pdf at the top.'}
          </p>
        </section>
        <section>
          <h2>Text recognition</h2>
          <p>Languages on this computer: {langs.map(ocrName).join(', ') || 'English'}.</p>
          <p className="fhint">
            Add more from the Make searchable tool. Each is downloaded once and then works offline.
          </p>
        </section>
        <section>
          <h2>
            Ask Claude <small>optional</small>
          </h2>
          <p>
            With your own Claude API key, Summarize can write a summary and answer questions about a document.
          </p>
          {s.hasAiKey ? (
            <Group label="API key">
              <div className="inline">
                <span className="stat">A key is saved on this computer.</span>
                <Button
                  onClick={async () => {
                    await app.save({ aiKey: '' });
                    toast('Key removed.');
                  }}
                >
                  Remove
                </Button>
              </div>
            </Group>
          ) : (
            <Field label="API key">
              <span className="inline">
                <input
                  type="password"
                  value={key}
                  autoComplete="off"
                  placeholder="sk-ant-…"
                  onChange={(e) => setKey(e.target.value)}
                />
                <Button
                  kind="primary"
                  disabled={key.trim().length < 20}
                  onClick={async () => {
                    await app.save({ aiKey: key });
                    setKey('');
                    toast('Key saved.');
                  }}
                >
                  Save
                </Button>
              </span>
            </Field>
          )}
          <p className="fhint">
            You create the key in the Claude Console and pay Anthropic for what you use. The document’s text
            is sent to Anthropic only when you press the button, and is kept there for up to 30 days. If
            Claude Opus 5.6 declines a request, another Claude model may answer it.
          </p>
          <Button
            kind="ghost"
            icon={<ExternalLink size={15} />}
            onClick={() => call('open-url', 'https://platform.claude.com/settings/keys')}
          >
            Get a key
          </Button>
        </section>
        <section className="about">
          <Mark size={34} />
          <div>
            <b>Paperloom {app.version}</b>
            <p className="fhint">
              Your files stay on this computer. Paperloom goes online only to fetch language packs, open a web
              page you want to save, or ask Claude if you set that up. Built with MuPDF, Ghostscript,
              LibreOffice, qpdf, Tesseract, Bergamot and PDF.js. Free software under the GNU AGPL 3.0.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
