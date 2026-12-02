import fs from 'node:fs';
import path from 'node:path';

/**
 * Generates a real 8-page illustrated PDF ("Voyages & Chronicles")
 * with crisp serif typography and vector illustration so the flipbook
 * demo works 100% offline with zero external assets.
 */

function escapePdfText(str) {
  return str.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrapParagraph(text, maxChars = 66) {
  const words = text.split(/\s+/);
  const lines = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ' ' + word;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function buildTextStream(paragraphs, startY = 720, lineHeight = 15) {
  const ops = [];
  let y = startY;
  for (const p of paragraphs) {
    const lines = wrapParagraph(p, 64);
    for (let i = 0; i < lines.length; i++) {
      const prefix = i === 0 ? '   ' : '';
      ops.push(
        `BT /F1 10.5 Tf 62 ${y.toFixed(1)} Td (${escapePdfText(prefix + lines[i])}) Tj ET`,
      );
      y -= lineHeight;
    }
    y -= 8;
  }
  return ops.join('\n');
}

function buildPage1Illustration() {
  // Vector line-art engraving frame inspired by classic book plates
  const cmds = [
    'q',
    '0.15 0.15 0.15 RG 0.96 0.96 0.94 rg 1.2 w',
    '120 420 355 290 re B',
    '0.8 w 126 426 343 278 re S',
    // Sky hatching lines
    '0.45 w 0.45 0.45 0.45 RG',
  ];
  for (let y = 610; y <= 696; y += 6) {
    cmds.push(`132 ${y} m 463 ${y} l S`);
  }
  // Distant hills and castle silhouette
  cmds.push(
    '0.18 0.18 0.18 RG 0.25 0.27 0.26 rg 1 w',
    '132 510 m 195 565 l 250 535 l 320 578 l 390 540 l 463 558 l 463 430 l 132 430 l h B',
    // Foreground stone tower
    '0.88 0.88 0.85 rg 1.1 w',
    '195 430 78 190 re B',
    // Tower battlements
    '192 620 18 16 re B 222 620 22 16 re B 256 620 19 16 re B',
    // Foreground arches / bridge
    '0.12 0.12 0.12 RG 0.72 0.72 0.69 rg',
    '290 430 140 76 re B',
    // Stylized explorer silhouette standing beside the tower
    '0.12 0.12 0.12 rg',
    '275 430 34 148 re f',
    '292 594 14 0 360', // helper removed below - draw circle via curves:
  );
  cmds.pop(); // remove dummy line
  // Head circle with 4 bezier segments
  cmds.push(
    '0.12 0.12 0.12 rg',
    '292 606 m 302 606 306 596 306 592 c 306 582 298 578 292 578 c 282 578 278 586 278 592 c 278 600 284 606 292 606 c f',
    // Cross-hatch shading on ground
    '0.5 w 0.2 0.2 0.2 RG',
  );
  for (let x = 136; x <= 456; x += 14) {
    cmds.push(`${x} 430 m ${x + 12} 458 l S`);
  }
  cmds.push('Q');
  return cmds.join('\n');
}

const pageContents = [
  // Page 1: Illustration + opening text (like the left page in the screenshot)
  () => [
    buildPage1Illustration(),
    buildTextStream(
      [
        'When I had for some time entertained their Excellencies, to their infinite satisfaction and surprise, I desired they would do me the honor to present my most humble respects to the emperor their master, the renown of whose virtues had so justly filled the whole world with admiration.',
        'The next time I had the honor to see our emperor, I desired his general license to wait on the neighboring monarch, which he was pleased to grant me, as I could plainly perceive, in a very cold manner; but could not guess the reason, till I had a whisper from a certain person.',
        'It is to be observed, that these ambassadors spoke to me by an interpreter, the languages of both empires differing as much from each other as any two in Europe.',
      ],
      392,
      15.5,
    ),
  ].join('\n'),

  // Page 2: Rich full-page prose (like the right page in the screenshot)
  () =>
    [
      'BT /F2 13 Tf 62 742 Td (CHAPTER VI — OF THE INHABITANTS & CUSTOMS) Tj ET',
      buildTextStream(
        [
          'Languages of both empires differing as much from each other as any two in Europe, and each nation priding itself upon the antiquity, beauty, and energy of its own tongue, with an avowed contempt for that of its neighbor; yet our emperor, standing upon the advantage he had gained, obliged them to deliver their credentials in our native speech.',
          'And it must be confessed, that from the great intercourse of trade and commerce between both realms, from the continual reception of exiles who are mutual among them, and from the custom in each empire to send their nobility and richer gentry to polish themselves in the world, there are few persons of distinction who cannot converse freely.',
          'The reader may remember, that when I signed those articles upon which I recovered my liberty, there were some which I disliked upon account of their being too servile; neither could anything but an extreme necessity have forced me to submit. Yet being now advanced in favor, those offices were looked upon as beneath my dignity.',
          'Several of the emperor’s council came to me immediately to consult upon the extraordinary news that the great wing of the palace was endangered by carelessness, and that no ordinary buckets could reach the roof in time without swift assistance.',
          'Their manner of writing is very peculiar, being neither from the left to the right, like the Europeans; nor from the right to the left, like the Arabians; nor from up to down, like the Chinese; but aslant from one corner of the paper to the other, like ladies in England.',
        ],
        708,
        15,
      ),
    ].join('\n'),

  // Page 3
  () =>
    [
      'BT /F2 13 Tf 62 742 Td (CHAPTER VII — CONCERNING THE ROYAL COURT) Tj ET',
      buildTextStream(
        [
          'It was congratulation enough for a single morning when a messenger arrived from the royal apartments bearing a sealed parchment bound with emerald ribbon. Every scholar in the capital gathered beneath the colonnade to hear the proclamation read aloud.',
          'Although I ought to have been satisfied with the modest quarters assigned to me near the western gate, my curiosity regarding their mechanical arts led me each afternoon into the workshops of the clockmakers and cartographers.',
          'They calculate the circumference of their island with brass astrolabes no larger than a silver coin, yet their charts agree to the breadth of a single meadow. When I sketched our own ocean vessels on parchment, three astronomers spent the entire evening measuring the curvature of the hull.',
          'I have often reflected that smallness of stature breeds an extraordinary precision of craft. Their printed books, though bound in sturdy green linen no thicker than a thumb, contain hundreds of crisp leaves sewn with silk thread.',
          'In the evening the chancellor invited me to inspect the library of state, where volumes rested in cedar presses illuminated by tall brass lanterns reflecting warmly across the polished floorboards.',
        ],
        708,
        15.5,
      ),
    ].join('\n'),

  // Page 4
  () =>
    [
      'BT /F2 13 Tf 62 742 Td (CHAPTER VIII — THE ART OF PRINTING & BINDING) Tj ET',
      buildTextStream(
        [
          'Among their most admired inventions is a press crafted of seasoned walnut, capable of impressing both sides of a sheet in balanced alignment so that when a reader turns the corner of any leaf, the reverse lines fall naturally into view.',
          'The master binder showed me how each signature is folded, pressed beneath heavy granite blocks, and fitted into dyed buckram boards with reinforced spines. A slight shadow always gathers along the central gutter, lending depth to the open spread.',
          'Readers in the academy prefer turning pages slowly by the lower corner, watching the paper arc gently toward the spine before settling smoothly onto the opposite board.',
          'For travelers who carry manuscripts aboard ship, smaller pocket editions are also prepared, displaying a single leaf at a time when narrow cabin tables forbid opening two pages side by side.',
          'Whether read in quiet daylight or beside a dark-timbered study lamp at midnight, the clarity of the impression remains effortless on the eyes.',
        ],
        708,
        15.5,
      ),
    ].join('\n'),

  // Page 5
  () =>
    [
      'BT /F2 13 Tf 62 742 Td (CHAPTER IX — PREPARATIONS FOR DEPARTURE) Tj ET',
      buildTextStream(
        [
          'By the third week of autumn, favorable winds began blowing steadily from the northwest harbor. Carpenters completed repairs on the mainmast while provisioners stowed casks of fresh water and crates of preserved fruit below deck.',
          'Before my departure, the royal treasurer presented me with three volumes of coastal surveys and a brass compass engraved with the emblem of the green crown.',
          'Crowd upon crowd assembled along the stone breakwater at dawn, waving linen handkerchiefs as the anchor chain rattled upward and our sails caught the morning breeze.',
          'From the stern gallery I watched the white towers diminish into the mist until nothing remained visible save a faint emerald line along the horizon.',
        ],
        708,
        15.5,
      ),
    ].join('\n'),

  // Page 6
  () =>
    [
      'BT /F2 13 Tf 62 742 Td (CHAPTER X — THE OPEN SEA & RETURN) Tj ET',
      buildTextStream(
        [
          'For fourteen days our brigantine sailed briskly across sunlit waters, accompanied by schools of silver flying fish and long-winged albatrosses circling effortlessly above the wake.',
          'During the calm watches of the afternoon, I arranged my journals in chronological order, comparing every observation with the royal surveys gifted to me before sailing.',
          'On the fifteenth morning the lookout sighted a merchantman flying familiar colors two leagues to leeward. Within an hour our boats met upon the swell, and I was welcomed aboard with great astonishment when I produced the miniature curiosities in my sea chest.',
          'Thus concluded the first of my remarkable voyages, whose full chronicle now rests safely bound between these covers for every curious reader.',
        ],
        708,
        15.5,
      ),
    ].join('\n'),
];

function generatePdf() {
  const objects = [];
  const addObj = (body) => {
    objects.push(body);
    return objects.length;
  };

  // 1: Catalog, 2: Pages, 3: Font F1 (Times-Roman), 4: Font F2 (Times-Bold), 5: Info
  addObj('<< /Type /Catalog /Pages 2 0 R >>');
  const pageIdsPlaceholderIndex = objects.length;
  addObj(''); // Placeholder for Pages object
  const f1Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>');
  const f2Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold >>');
  const infoId = addObj(
    '<< /Title (Voyages & Chronicles) /Author (Jonathan Swift) /Subject (Universal PDF Flipbook Sample) >>',
  );

  const pageIds = [];
  for (let i = 0; i < pageContents.length; i++) {
    const streamBody =
      pageContents[i]() +
      `\nBT /F1 9.5 Tf 290 34 Td (- ${i + 1} -) Tj ET`;
    const streamLen = Buffer.byteLength(streamBody, 'utf8');
    const contentId = addObj(
      `<< /Length ${streamLen} >>\nstream\n${streamBody}\nendstream`,
    );
    const pageId = addObj(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 810] /Resources << /Font << /F1 ${f1Id} 0 R /F2 ${f2Id} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    pageIds.push(pageId);
  }

  objects[pageIdsPlaceholderIndex] = `<< /Type /Pages /Kids [${pageIds
    .map((id) => `${id} 0 R`)
    .join(' ')}] /Count ${pageIds.length} >>`;

  const chunks = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'binary')];
  const offsets = [0];
  let bytePos = chunks[0].length;

  for (let i = 0; i < objects.length; i++) {
    offsets.push(bytePos);
    const entry = `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
    const buf = Buffer.from(entry, 'utf8');
    chunks.push(buf);
    bytePos += buf.length;
  }

  const xrefOffset = bytePos;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }

  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(xref + trailer, 'utf8'));

  return Buffer.concat(chunks);
}

const outDir = path.resolve(process.cwd(), 'example/public');
fs.mkdirSync(outDir, { recursive: true });
const outPath = path.join(outDir, 'sample.pdf');
fs.writeFileSync(outPath, generatePdf());
console.log(`Generated ${outPath}`);
