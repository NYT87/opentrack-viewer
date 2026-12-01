# Bringing the overlay into Premiere Pro

Written for: Premiere Pro 26 (the 2026 release). This is the release the steps were aimed at; no Adobe page that states a version could be read.

These steps do not come from Premiere Pro's documentation, which could not be read, and have not yet been checked in Premiere Pro. Screenshots will be added when they are.

**What that sentence rests on.** Adobe's help pages answered with an error to the automated reader used to write this guide, and no other Adobe documentation could be read. So none of the steps below is taken from a page that was read. They are kept to the general ones (an image sequence at a stated frame rate, alpha interpreted as straight, a track above the clip), and most are marked (unsourced). Treat every step as unsourced, marked or not.

## Which export to choose

In the overlay page's Export overlay panel, set **For** to Premiere Pro. It picks **PNG sequence (ZIP)**: the PNG sequence is the format every editor reads, and the MOV is not recommended until it has been imported in Premiere Pro. Unzip the ZIP first; Premiere Pro reads the frames from a folder.

## Import it

1. Choose File, Import, open the unzipped folder and select the first frame (unsourced).
2. Tick the Image Sequence option in the import dialog, so the frames arrive as one clip, then import (unsourced).
3. Select the clip in the Project panel and choose Clip, Modify, Interpret Footage (unsourced). Set the frame rate to the Frame rate chosen in the Export overlay panel (after a PNG export finishes the panel also says "set the sequence to … fps") by choosing Assume this frame rate. A wrong rate makes the overlay run too fast or too slow against the clip.
4. In the same dialog set the alpha channel to Straight (unsourced). A PNG file stores straight alpha (a property of the PNG format, not a statement from the vendor); reading it as premultiplied leaves dark edges around text and shapes.

The exported ZIP also holds overlay-export.json, which says the rate and, where the video has one, its timecode.

## The MOV

**Transparent MOV (PNG frames)** is one file of the same frames with alpha and, only when the export's frame rate is the source's and the source has a timecode track, a timecode track. Whether Premiere Pro reads it, and keeps its alpha, is unknown: no documentation was read and nobody has tried it. Use it only if you are willing to fall back to the PNG sequence.

## Place it over the clip

The first frame is the clip's first moment, or the start of the cut you set on the overlay page. The Export overlay panel shows "Timecode at the first frame" when the source has a timecode (otherwise it says so); a time taken from the file's creation time is a time of day your editor may not show. Drag the overlay clip onto the track above your video clip and line its start up with that moment (unsourced). If you did not cut the video, its start is the start of the clip.

With **Number the frames by the source’s frames** ticked (offered only at the source's own frame rate, and when the source has a timecode), the files are named by the source's own frame numbers, so the first file's number is the source's frame counter at that point.

## Trim and scale

The overlay is drawn at the picture size you chose in the Export overlay panel. If it is the same size as your sequence it needs no scaling. If not, select it and change Scale in Effect Controls, or use Scale to Frame Size on the clip (unsourced). Trim it with the Razor or by dragging its ends, like any clip.

## Data for your own graphics

The Data for editors panel's **Markers for Premiere (XML)** file and the **Captions (SRT)** file are written for Premiere Pro. How Premiere Pro imports them (File, Import, or the captions workflow) was not read; try File, Import for the XML and the captions workflow for the SRT (unsourced). The mgJSON file is for After Effects: see the [After Effects guide](#/guides/after-effects).

## Common problems

- **Wrong frame rate.** The overlay drifts against the clip. Interpret the footage again at the rate the Export overlay panel states.
- **Dark or light fringes.** The alpha is interpreted as the wrong kind; switch Straight and Premultiplied in Interpret Footage and compare.
- **A sequence imported as stills.** Each frame is a clip a few seconds long: delete them and import again with Image Sequence ticked.
- **Variable frame rate phone footage.** Phone footage often has a variable frame rate (unsourced), and the overlay is exact at one fixed rate, so it can drift against such a clip. Convert the footage to a constant frame rate first and check the end of the clip.

## Sources

- Read: nothing. [https://helpx.adobe.com/premiere-pro/using/supported-file-formats.html](https://helpx.adobe.com/premiere-pro/using/supported-file-formats.html) answered HTTP 403 on 2026-11-26 and was not retried; no other Adobe page could be read.
- Not read: Adobe's Premiere Pro user guide, in whole.
