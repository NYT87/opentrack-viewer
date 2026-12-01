# Bringing the overlay into After Effects

Written for: After Effects 26 (the 2026 release). This is the release the steps were aimed at; no Adobe page that states a version could be read.

These steps do not come from After Effects's documentation, which could not be read, and have not yet been checked in After Effects. Screenshots will be added when they are.

**What that sentence rests on.** Adobe's help pages answered with an error to the automated reader used to write this guide, and no other Adobe documentation could be read. So none of the steps below is taken from a page that was read. They are kept to the general ones and most are marked (unsourced). Treat every step as unsourced, marked or not.

## Which export to choose

Set **For** to After Effects in the Export overlay panel. It picks **PNG sequence (ZIP)**, the format every editor reads; the MOV is not recommended until it has been imported in After Effects. Unzip it first. For the numbers, use the Data for editors panel's **After Effects data (mgJSON)**.

## Import the picture

1. Choose File, Import, File, select the first frame, and tick PNG Sequence before importing (unsourced).
2. Select the footage item and choose File, Interpret Footage, Main (unsourced). Set Assume this frame rate to the rate the Export overlay panel names, and set Alpha to Straight. A PNG file stores straight alpha (a property of the PNG format, not a statement from the vendor).
3. Drag it into a composition above your video layer, with the composition at the same rate.

## Import the data

The mgJSON file is made for After Effects: **After Effects data (mgJSON)** in the Data for editors panel. Import it like footage (File, Import, File) and its numbers appear as properties of that item that expressions can read (unsourced; how After Effects lists them was not read). Over 3 hours the panel gives a ZIP of parts: unzip it and import each. Positions are in the file only if you ticked **Include positions**. Values are in stored units (m/s, m, bpm and so on), stated in each file; convert them in your expression if you want miles or km/h.

Captions and markers are files for the other editors; After Effects reads the mgJSON data.

## Place it over the clip

The overlay's first frame is the clip's first moment or the start of your cut; the Export overlay panel shows "Timecode at the first frame" when the source has a timecode (otherwise it says so); a time taken from the file's creation time is a time of day your editor may not show. Place the overlay layer so its first frame sits at that moment of the footage (unsourced), and trim the layer to the clip.

## Trim and scale

If the export's picture size differs from the composition, use the layer's Scale property (unsourced). To shorten or lengthen the overlay in time, trim the layer; do not stretch it, since that changes the rate and the data no longer lines up.

## Common problems

- **Wrong frame rate.** After Effects interprets a sequence at its default rate unless told otherwise; interpret it at the export's rate.
- **Premultiplied or straight.** Fringes around text mean the alpha is interpreted the wrong way; toggle it in Interpret Footage.
- **A sequence imported as stills.** Each frame is a layer: remove them and import again with PNG Sequence ticked.
- **Variable frame rate phone footage.** It can drift against the overlay; convert it to a constant rate first and check the end of the clip.
- **The MOV.** **Transparent MOV (PNG frames)** is one file with alpha and sometimes a timecode track, but whether After Effects reads it is unknown.

## Sources

- Read: nothing. [https://helpx.adobe.com/after-effects/using/importing-footage-supported-file-types.html](https://helpx.adobe.com/after-effects/using/importing-footage-supported-file-types.html) answered HTTP 403 on 2026-11-26 and was not retried; no other Adobe page could be read.
- Not read: Adobe's After Effects user guide, in whole, including its description of JSON footage.
