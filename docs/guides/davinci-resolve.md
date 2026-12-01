# Bringing the overlay into DaVinci Resolve

Written for: DaVinci Resolve 20. Blackmagic's site named Resolve 21 on 2026-11-26; its documentation was not read.

Only the choice of export comes from DaVinci Resolve's documentation (a codec list); the import steps do not, and they have not yet been checked in DaVinci Resolve. Screenshots will be added when they are.

**What that sentence rests on.** Only Blackmagic's "Supported Formats and Codecs" list for Resolve 20 was read. Nothing below comes from the Resolve manual, which could not be read: treat every step as unsourced, marked or not, except what that list says.

## Which export to choose

Set **For** to DaVinci Resolve in the Export overlay panel. It picks **PNG sequence (ZIP)**: the list names PNG as a still format and PNG inside a QuickTime movie, and does not list WebM. It does not say whether a movie's alpha is kept on import, so the sequence is the safe pick. **Transparent MOV (PNG frames)** is worth a try; check its alpha over a picture.

## Import it

1. Unzip the ZIP. On the Media page, select the frames in the folder and add them to the media pool as one clip (unsourced; how Resolve shows an image sequence was not read).
2. Check the clip's frame rate in Clip Attributes against the rate the Export overlay panel names, and set it if it differs (unsourced).
3. Set the clip's alpha mode to Straight in Clip Attributes if the edges look wrong (unsourced). A PNG file stores straight alpha (a property of the PNG format, not a statement from the vendor).

## Data for your own use

- **Markers for Resolve (EDL)** and **Markers for Final Cut and Resolve (FCPXML)** are in the Data for editors panel; importing them may build a new timeline from the file rather than add markers to yours (unsourced; Resolve's manual was not read, so check what File, Import, Timeline does with them).
- **Captions (SRT)** go on a subtitle track (unsourced).

## Place it over the clip

Put the overlay on a video track above your clip and start it at the clip's first moment, or at the start of the cut you set; the Export overlay panel shows "Timecode at the first frame" when the source has a timecode (otherwise it says so); a time taken from the file's creation time is a time of day your editor may not show (unsourced). The timeline's own start timecode (Project Settings) decides what that is in the timeline (unsourced).

## Trim and scale

Trim the overlay by dragging its ends. If its size differs from the timeline's, use Zoom in the Inspector's Transform, or the clip's scaling setting (unsourced).

## Common problems

- **Wrong frame rate.** Set the clip's frame rate to the export's.
- **Premultiplied or straight.** Fringes mean the alpha mode is wrong; try the other.
- **A sequence imported as stills.** Each frame is its own clip: remove them and import the sequence as one clip.
- **Variable frame rate phone footage.** It can drift against the overlay; convert it to a constant frame rate first and check the end of the clip (unsourced).

## Sources

- Read on 2026-11-26: [https://documents.blackmagicdesign.com/SupportNotes/DaVinci_Resolve_20_Supported_Codec_List.pdf](https://documents.blackmagicdesign.com/SupportNotes/DaVinci_Resolve_20_Supported_Codec_List.pdf) ("Supported Formats and Codecs", July 2025; the PDF's text was extracted).
- Not read: the Resolve 20 manual and the Editor's Guide ([https://documents.blackmagicdesign.com/UserManuals/DaVinci-Resolve-20-Editors-Guide.pdf](https://documents.blackmagicdesign.com/UserManuals/DaVinci-Resolve-20-Editors-Guide.pdf) was too large for the reader).
