import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { call } from '../renderer/api';
import { useApp } from '../renderer/context';
import { ocrName } from '../renderer/tools/languages';
import { Mark } from '../renderer/ui/icons';
import { Button, Segmented } from '../renderer/ui/kit';

const SITE = 'https://github.com/mayurkharad/paperloom';
export function SettingsPage() {
  const app = useApp();
  const [langs, setLangs] = useState<string[]>([]);
  useEffect(() => {
    call<string[]>('ocr-installed')
      .then(setLangs)
      .catch(() => {});
  }, []);
  return (
    <div className="settings">
      <div>
        <section>
          <h2>Appearance</h2>
          <Segmented
            label="Theme"
            value={app.settings.theme}
            onChange={(theme) => app.save({ theme })}
            options={[
              { value: 'system', label: 'Same as phone' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
          />
        </section>
        <section>
          <h2>Finished files</h2>
          <p>
            Saved in <b>Downloads, Paperloom</b>.
          </p>
          <p className="fhint">
            Your original is never changed. If a name is taken, Paperloom adds a number to the new file.
          </p>
        </section>
        <section>
          <h2>Text recognition</h2>
          <p>Languages on this phone: {langs.map(ocrName).join(', ') || 'English'}.</p>
          <p className="fhint">
            Add more from the OCR PDF tool. Each is downloaded once and then works offline.
          </p>
        </section>
        <section>
          <h2>Privacy</h2>
          <p>
            Your files stay on this phone. Paperloom has no accounts, no ads and no tracking, and never
            uploads your documents.
          </p>
          <p className="fhint">
            It goes online only to fetch a language pack you ask for, or a web page you want to save as PDF.
          </p>
          <Button
            icon={<ExternalLink size={16} />}
            onClick={() => call('open-url', `${SITE}/blob/main/PRIVACY.md`)}
          >
            Privacy policy
          </Button>
        </section>
        <section className="about">
          <Mark size={34} />
          <div>
            <b>Paperloom {app.version}</b>
            <p className="fhint">
              Built with MuPDF, Ghostscript, qpdf, Tesseract, Bergamot and PDF.js. Free software under the GNU
              AGPL 3.0.
            </p>
            <button type="button" className="link" onClick={() => call('open-url', SITE)}>
              Source code
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
