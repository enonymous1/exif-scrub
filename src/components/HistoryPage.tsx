import {
  COMPARISON,
  CONCERNS,
  GOOD_USES,
  SOURCES,
  TIMELINE,
  WARTS,
  sourceById,
  type NoteItem,
} from "../lib/history";

/* Background & history view. All content is static data from
   lib/history.ts; external source links open in a new tab and are
   never fetched (CSP connect-src 'none' still applies). */

function SourceRefs({ ids }: { ids: string[] }) {
  return (
    <span className="source-refs">
      {ids.map((id) => {
        const index = SOURCES.findIndex((source) => source.id === id);
        return (
          <a key={id} href={`#source-${id}`} aria-label={`Source ${index + 1}: ${sourceById(id).label}`}>
            [{index + 1}]
          </a>
        );
      })}
    </span>
  );
}

function NoteList({ items }: { items: NoteItem[] }) {
  return (
    <ul className="note-list">
      {items.map((item) => (
        <li key={item.title}>
          <h3>{item.title}</h3>
          <p>
            {item.body} <SourceRefs ids={item.sourceIds} />
          </p>
        </li>
      ))}
    </ul>
  );
}

/* JPEG anatomy diagram. Theme-aware via currentColor/CSS variables;
   the table below it carries the same information as text. */
const ANATOMY_BLOCKS = [
  { label: "SOI", sub: "start", tone: "keep" },
  { label: "APP0 JFIF", sub: "kept", tone: "keep" },
  { label: "APP1 EXIF", sub: "rebuilt", tone: "rebuild" },
  { label: "APP1 XMP", sub: "dropped*", tone: "drop" },
  { label: "APP13 IPTC", sub: "dropped*", tone: "drop" },
  { label: "APP2 ICC", sub: "kept*", tone: "keep" },
  { label: "SOS scan", sub: "pixels, byte-identical", tone: "pixels" },
  { label: "EOI", sub: "end", tone: "keep" },
] as const;
const ANATOMY_IFDS = [
  { label: "0th IFD", sub: "make, model, orientation", tone: "mixed" },
  { label: "Exif IFD", sub: "exposure kept · serials removed", tone: "mixed" },
  { label: "GPS IFD", sub: "removed", tone: "drop" },
  { label: "MakerNote", sub: "removed", tone: "drop" },
  { label: "1st IFD", sub: "thumbnail removed", tone: "drop" },
] as const;

function AnatomyDiagram() {
  const blocks = ANATOMY_BLOCKS;
  const ifds = ANATOMY_IFDS;
  const boxW = 118;
  const gap = 8;
  const width = blocks.length * boxW + (blocks.length - 1) * gap;
  return (
    <svg
      className="anatomy-svg anatomy-wide"
      viewBox={`0 0 ${width} 210`}
      role="img"
      aria-labelledby="anatomy-title anatomy-desc"
    >
      <title id="anatomy-title">Anatomy of a JPEG file and its EXIF block</title>
      <desc id="anatomy-desc">
        A JPEG is a sequence of segments. Share-safe rebuilds the APP1 EXIF
        segment keeping camera settings and removing GPS, MakerNote, and the
        embedded thumbnail; drops XMP and IPTC segments; and copies the
        compressed SOS pixel data byte for byte.
      </desc>
      {blocks.map((block, i) => (
        <g key={block.label} className={`anatomy-box tone-${block.tone}`}>
          <rect x={i * (boxW + gap)} y={8} width={boxW} height={58} rx={9} />
          <text x={i * (boxW + gap) + boxW / 2} y={34} textAnchor="middle" className="anatomy-label">
            {block.label}
          </text>
          <text x={i * (boxW + gap) + boxW / 2} y={53} textAnchor="middle" className="anatomy-sub">
            {block.sub}
          </text>
        </g>
      ))}
      {/* Connector from APP1 EXIF down to the IFD row. */}
      <path
        d={`M ${2 * (boxW + gap) + boxW / 2} 66 V 92 H ${width / 2}`}
        className="anatomy-connector"
        fill="none"
      />
      <text x={width / 2} y={110} textAnchor="middle" className="anatomy-caption">
        Inside APP1 EXIF: a TIFF structure of tag directories (IFDs)
      </text>
      {ifds.map((ifd, i) => {
        const w = 190;
        const total = ifds.length * w + (ifds.length - 1) * gap;
        const x = (width - total) / 2 + i * (w + gap);
        return (
          <g key={ifd.label} className={`anatomy-box tone-${ifd.tone}`}>
            <rect x={x} y={122} width={w} height={58} rx={9} />
            <text x={x + w / 2} y={148} textAnchor="middle" className="anatomy-label">
              {ifd.label}
            </text>
            <text x={x + w / 2} y={167} textAnchor="middle" className="anatomy-sub">
              {ifd.sub}
            </text>
          </g>
        );
      })}
      <text x={width / 2} y={202} textAnchor="middle" className="anatomy-caption">
        * XMP/IPTC/ICC follow your field selections; Share-safe drops XMP/IPTC and keeps ICC color.
      </text>
    </svg>
  );
}

/* Stacked anatomy for narrow screens: same blocks, vertical stack,
   no sideways scrolling. CSS shows exactly one of the two diagrams. */
function AnatomyDiagramStacked() {
  const width = 360;
  const rowH = 46;
  const gap = 6;
  const captionH = 34;
  const blocksH = ANATOMY_BLOCKS.length * (rowH + gap);
  const ifdsY = blocksH + captionH;
  const ifdsH = ANATOMY_IFDS.length * (rowH + gap);
  const height = ifdsY + ifdsH + 44;
  const row = (
    block: { label: string; sub: string; tone: string },
    y: number,
    indent: number,
  ) => (
    <g key={`${block.label}-${y}`} className={`anatomy-box tone-${block.tone}`}>
      <rect x={indent} y={y} width={width - indent} height={rowH} rx={9} />
      <text x={indent + 14} y={y + rowH / 2 + 5} className="anatomy-label">
        {block.label}
      </text>
      <text
        x={width - 14}
        y={y + rowH / 2 + 4}
        textAnchor="end"
        className="anatomy-sub"
      >
        {block.sub}
      </text>
    </g>
  );
  return (
    <svg
      className="anatomy-svg anatomy-stacked"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-labelledby="anatomy-title-stacked anatomy-desc-stacked"
    >
      <title id="anatomy-title-stacked">
        Anatomy of a JPEG file and its EXIF block
      </title>
      <desc id="anatomy-desc-stacked">
        A JPEG is a sequence of segments. Share-safe rebuilds the APP1 EXIF
        segment keeping camera settings and removing GPS, MakerNote, and
        the embedded thumbnail; drops XMP and IPTC segments; and copies
        the compressed SOS pixel data byte for byte.
      </desc>
      {ANATOMY_BLOCKS.map((block, i) => row(block, i * (rowH + gap), 0))}
      <text x={width / 2} y={blocksH + 22} textAnchor="middle" className="anatomy-caption">
        Inside APP1 EXIF: TIFF tag directories (IFDs)
      </text>
      {ANATOMY_IFDS.map((ifd, i) => row(ifd, ifdsY + i * (rowH + gap), 28))}
      <text x={width / 2} y={height - 22} textAnchor="middle" className="anatomy-caption">
        * XMP/IPTC/ICC follow your field selections;
      </text>
      <text x={width / 2} y={height - 4} textAnchor="middle" className="anatomy-caption">
        Share-safe drops XMP/IPTC, keeps ICC color.
      </text>
    </svg>
  );
}

export function HistoryPage({ headingRef }: { headingRef: React.RefObject<HTMLHeadingElement | null> }) {
  return (
    <article className="history">
      <header className="intro">
        <h1 ref={headingRef} tabIndex={-1}>
          Background &amp; history: how photos learned to talk
        </h1>
        <p>
          EXIF metadata was designed in 1995 so cameras and computers could
          agree about a photo. It now rides along on nearly every image
          shared online, carrying location, identity, and history its
          subjects never typed. This page traces how that happened, what
          the alternatives are, where the format failed, and what to do
          about it. Researched 2026-12-14; numbered references point to
          the sources at the end.
        </p>
      </header>

      <section className="card history-section" aria-labelledby="history-timeline">
        <h2 id="history-timeline">Timeline</h2>
        <ol className="timeline">
          {TIMELINE.map((entry) => (
            <li key={`${entry.year}-${entry.title}`} className="timeline-entry">
              <p className="timeline-date">{entry.dateLabel}</p>
              <div>
                <h3>{entry.title}</h3>
                <p>
                  {entry.body} <SourceRefs ids={entry.sourceIds} />
                </p>
              </div>
            </li>
          ))}
        </ol>
        <p className="history-note">
          The pattern to notice: capability arrived first, consequences
          later. GPS (1997) preceded phone-location privacy thinking by a
          decade; timezones took until 2016; non-ASCII text until 2023.
          The format was never designed for publication — it was designed
          for a camera and its owner's computer, and the web inherited it.
        </p>
      </section>

      <section className="card history-section" aria-labelledby="history-anatomy">
        <h2 id="history-anatomy">Anatomy of a JPEG</h2>
        <p>
          A JPEG is a sequence of marker segments. Metadata lives in the
          APPn segments before the compressed pixel data (the SOS scan),
          which is why metadata can be removed or rebuilt without touching
          image quality: exif-scrub splices segments and copies the scan
          byte for byte, then re-parses the result to prove it.
        </p>
        <div className="anatomy-scroll" tabIndex={0} aria-label="JPEG anatomy diagram">
          <AnatomyDiagram />
          <AnatomyDiagramStacked />
        </div>
        <div className="table-scroll" tabIndex={0}>
          <table className="history-table">
            <caption>What Share-safe does to each block</caption>
            <thead>
              <tr>
                <th scope="col">Block</th>
                <th scope="col">Contains</th>
                <th scope="col">Share-safe</th>
              </tr>
            </thead>
            <tbody>
              <tr><td>APP1 EXIF — 0th/Exif IFD</td><td>Make, model, orientation, exposure, timestamps, serials</td><td>Rebuilt: settings kept, identity/time removed</td></tr>
              <tr><td>APP1 EXIF — GPS IFD</td><td>Latitude, longitude, altitude, direction, fix time</td><td>Removed</td></tr>
              <tr><td>APP1 EXIF — MakerNote</td><td>Proprietary vendor blob, often a second serial copy</td><td>Removed</td></tr>
              <tr><td>APP1 EXIF — 1st IFD</td><td>Embedded thumbnail preview</td><td>Removed</td></tr>
              <tr><td>APP1 XMP</td><td>Descriptions, rights, edit history, mirrored GPS</td><td>Dropped</td></tr>
              <tr><td>APP13 IPTC</td><td>Creator, credit, copyright, caption</td><td>Dropped (keep via Custom for credit)</td></tr>
              <tr><td>APP2 ICC</td><td>Color profile</td><td>Kept — colors stay correct</td></tr>
              <tr><td>SOS scan</td><td>Compressed pixels</td><td>Copied byte-identical, verified</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="card history-section" aria-labelledby="history-alternatives">
        <h2 id="history-alternatives">Alternatives — really, layers</h2>
        <p>
          These systems are not replacements for each other; a single file
          commonly carries several at once, duplicating the same facts.
          The dividing line that matters: EXIF, IPTC, XMP, ICC, and PNG
          text are <strong>unsigned claims</strong> anyone can edit, while
          C2PA is a <strong>signed provenance manifest</strong> whose
          tampering is detectable. <SourceRefs ids={["c2pa-spec"]} />
        </p>
        <p className="scroll-hint" aria-hidden="true">Table scrolls sideways on narrow screens.</p>
        <div className="table-scroll" tabIndex={0}>
          <table className="history-table comparison-table">
            <caption>Metadata layers compared</caption>
            <thead>
              <tr>
                <th scope="col">Layer</th>
                <th scope="col">Purpose</th>
                <th scope="col">Written by</th>
                <th scope="col">Signed?</th>
                <th scope="col">Editable / strippable?</th>
                <th scope="col">Privacy risk</th>
                <th scope="col">Ref</th>
              </tr>
            </thead>
            <tbody>
              {COMPARISON.map((row) => (
                <tr key={row.name}>
                  <th scope="row">{row.name}</th>
                  <td>{row.purpose}</td>
                  <td>{row.writtenBy}</td>
                  <td>{row.signed}</td>
                  <td>{row.editable}</td>
                  <td>{row.privacyRisk}</td>
                  <td><SourceRefs ids={row.sourceIds} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card history-section" aria-labelledby="history-warts">
        <h2 id="history-warts">What failed</h2>
        <NoteList items={WARTS} />
      </section>

      <section className="card history-section" aria-labelledby="history-good">
        <h2 id="history-good">Good uses today</h2>
        <p>
          Metadata is not the enemy — undisclosed metadata is. Kept
          deliberately, it earns its place:
        </p>
        <NoteList items={GOOD_USES} />
      </section>

      <section className="card history-section" aria-labelledby="history-privacy">
        <h2 id="history-privacy">Privacy concerns, mapped to the presets</h2>
        <ul className="note-list">
          {CONCERNS.map((concern) => (
            <li key={concern.title}>
              <h3>{concern.title}</h3>
              <p>
                {concern.body} <SourceRefs ids={concern.sourceIds} />
              </p>
              <p className="mitigation">{concern.mitigation}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="card history-section" aria-labelledby="history-what-to-do">
        <h2 id="history-what-to-do">What to do</h2>
        <ol className="advice-list">
          <li>
            <strong>Keep two copies.</strong> A private original with full
            metadata (your archive, your record) and a scrubbed copy for
            sharing. Scrubbing is one-way; archiving is not.
          </li>
          <li>
            <strong>Check before you share, not after.</strong> Especially
            direct file sends, marketplace listings, personal blogs, and
            anything showing children or a home.
          </li>
          <li>
            <strong>Don't rely on platform stripping.</strong> It varies
            by service, changes without notice, and does nothing for the
            file you email or host yourself.
          </li>
          <li>
            <strong>Mind the rights trade-off.</strong> Strip everything
            also removes creator, credit, and copyright. When attribution
            matters, use Edit-only or Custom to keep IPTC/XMP credit
            while removing GPS and serials.{" "}
            <SourceRefs ids={["iptc-standard"]} />
          </li>
          <li>
            <strong>Verify the export.</strong> A scrub you cannot check
            is a hope. The <a href="#/">tool view</a> re-parses every
            exported file and reports removed fields confirmed gone and
            pixels byte-identical — use the Share-safe preset as the
            default and read the verification panel.
          </li>
        </ol>
        <p>
          <a className="button primary history-cta" href="#/">
            Open the tool
          </a>
        </p>
      </section>

      <section className="card history-section" aria-labelledby="history-sources">
        <h2 id="history-sources">Sources</h2>
        <p className="history-note">
          Researched 2026-12-14. Primary sources preferred; where
          secondary sources conflicted (GPS introduction version, Exif
          2.31 year), the timeline notes say so and follow CIPA's
          document numbers. External links open in a new tab; this page
          itself makes no network requests.
        </p>
        <ol className="source-list">
          {SOURCES.map((source) => (
            <li key={source.id} id={`source-${source.id}`}>
              <a href={source.url} target="_blank" rel="noopener noreferrer">
                {source.label}
              </a>
            </li>
          ))}
        </ol>
      </section>
    </article>
  );
}
