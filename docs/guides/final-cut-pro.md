# Bringing the overlay into Final Cut Pro

Written for: Final Cut Pro for Mac 13.0, the newest version Apple's user guide listed on 2026-11-26.

These steps come from Final Cut Pro's documentation and have not yet been checked in Final Cut Pro. Screenshots will be added when they are.

**What that sentence rests on.** Part of Apple's guide was read, and the steps marked (Apple) come from it. Steps marked (unsourced) are not on a page that could be read.

## Which export to choose

Set **For** to Final Cut Pro in the Export overlay panel. It picks **Transparent MOV (PNG frames)**: Apple lists QuickTime movies, and the pages read do not describe image sequences as a clip, and the MOV keeps the alpha in one file. Whether Final Cut Pro keeps the alpha of a PNG-in-MOV file is not stated in the pages that were read, so check the first frame over a picture. If it comes in opaque, make a **PNG sequence (ZIP)** instead.

## Import it

1. Drag the .mov from the Finder into the timeline, or use the Media Import window (Apple, as summarised: media can be imported with the Media Import window or by dragging files from the Finder).
2. A PNG sequence, if you need one, is not described as a clip in the pages read; the pages read say still images behave like any other clip once imported (Apple), but not how a numbered sequence is handled (unsourced).

The movie's frame rate is the one the Export overlay panel names. Apple describes conforming a clip's frame rate to the project's by sampling frames (Apple, as summarised), so a project at another rate can drop or repeat frames; use a project at the same rate.

## Data for your own use

- **Captions (SRT)**: The pages read, as summarised, say SRT closed caption files can be imported directly into your project (Apple).
- **Markers for Final Cut and Resolve (FCPXML)**: imported through File, Import, XML (unsourced; Apple's XML page was not read).

## Place it over the clip

Put the movie above your video as a connected clip (unsourced; Apple's connect-clips page was not read) and start it at the clip's first moment, or at the start of the cut you set. The Export overlay panel shows "Timecode at the first frame" when the source has a timecode (otherwise it says so), and the movie carries its own timecode track only when the export's frame rate is the source's and the source has a timecode track.

## Trim and scale

Apple: you can adjust the Transform effect using controls in the viewer and Video inspector; Scale changes the image's size and Position X and Y move it (Apple). Trim the connected clip by dragging its ends (unsourced).

## Common problems

- **Wrong frame rate.** The project's rate differs from the export's; use matching settings.
- **Premultiplied or straight.** Fringes around text mean the alpha is read the wrong way; no page read says where Final Cut Pro sets this (unsourced), so compare with the PNG sequence.
- **Opaque overlay.** The alpha was not kept: use the PNG sequence.
- **A sequence imported as stills.** Each still becomes a clip of a few seconds (Apple, as summarised: the default for a still is 4 seconds). Delete them. If neither the MOV's alpha nor the sequence works in Final Cut Pro, this overlay cannot be used there as exported: the data files (captions, markers) still can, and a check in the editor will say more.
- **Variable frame rate phone footage.** Variable frame rate was not found in the pages read. Convert such footage to a constant rate first and check the end of the clip (unsourced).

## Sources

Read on 2026-11-26, in parts, and as summaries of each page rather than its exact words:

- [https://support.apple.com/guide/final-cut-pro/supported-media-formats-ver2833f855/mac](https://support.apple.com/guide/final-cut-pro/supported-media-formats-ver2833f855/mac)
- [https://support.apple.com/guide/final-cut-pro/import-from-your-mac-or-storage-device-ver418155a4/mac](https://support.apple.com/guide/final-cut-pro/import-from-your-mac-or-storage-device-ver418155a4/mac)
- [https://support.apple.com/guide/final-cut-pro/add-and-edit-still-images-verfc8a3df7/mac](https://support.apple.com/guide/final-cut-pro/add-and-edit-still-images-verfc8a3df7/mac)
- [https://support.apple.com/guide/final-cut-pro/resize-move-and-rotate-clips-verfc8a4713/mac](https://support.apple.com/guide/final-cut-pro/resize-move-and-rotate-clips-verfc8a4713/mac)
- [https://support.apple.com/guide/final-cut-pro/import-closed-captions-ver4185ef95a/mac](https://support.apple.com/guide/final-cut-pro/import-closed-captions-ver4185ef95a/mac)
- [https://support.apple.com/guide/final-cut-pro/conform-frame-sizes-and-rates-ver3363b44e/mac](https://support.apple.com/guide/final-cut-pro/conform-frame-sizes-and-rates-ver3363b44e/mac)

Not read: image sequences, connecting clips, XML import, retiming and variable frame rate, and alpha in imported movies.
