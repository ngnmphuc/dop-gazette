// How a headline shows a camera technique (the families are for recognition only, the page has no categories). No page here: tested by tests/test-techniques.mjs.
var FAMS=[
  ["film","Film & Film-Out",/\bfilm[- ]?outs?\b|\bprinted (?:to|on|onto) (?:16|35)\s?mm|\b(?:super\s?)?(?:16|8)\s?mm\b(?! f\/| t1| lens)|\bdouble-?x\b|\bbleach bypass|\bsilver retention|\bpush(?:ed)?[- ]process|\bcross[- ]process|\bblack[- ]and[- ]white (?:film|negative|stock|cinematography)|\bcelluloid\b|\b(?:shot|shooting) on (?:real )?film\b/i],
  ["format","Cameras & Formats",/\bvistavision\b|\b(?:65|70)\s?mm\b(?! f\/| t1| lens)|\b(?:5|8|15)-?perf\b|\b(?:in|for|on) imax\b|\bimax (?:cameras?|cinematography|film)\b|\blarge[- ]format\b|\bhidden cameras?\b|\baspect ratios?\b/i],
  ["ir","Infrared & Night",/\binfra-?red\b|\bday[- ]for[- ]night\b|\bthermal (?:camera|imag)|\bnight vision\b|\bmoonlight\b/i],
  ["lens","Lenses",/\banamorphics?\b|\bpetzval\b|\bdetun|\bvintage (?:lens|glass)|\bcustom lens|\bprobe lens|\btilt[- ]shift|\bsplit[- ]diopter|\bfish-?eye\b/i],
  ["filter","Filters & Color",/\borthochromatic\b|\bscotopic\b|\btechnicolor\b|\bfilters?\b(?=.*\b(?:look|color|colour|night)\b)|\bshow lut\b/i],
  ["light","Lighting",/\bcandle(?:light|lit|s)?\b|\boil lamps?\b|\bfirelight\b|\bnatural light\b|\bpractical (?:light|lamp)|\bpixel[- ]map|\blighting (?:a|the|east|break|up)\b|\bbreaks? down (?:the )?light/i],
  ["move","Camera Movement",/\blong takes?\b|\bone[- ](?:shot|take|er)\b|\boners?\b|\bsingle[- ](?:take|shot)\b|\bcontinuous (?:shot|take)|\bmotion control\b|\bunderwater\b|\bcrane shot/i],
  ["volume","LED Volume & Miniatures",/\bled (?:volume|wall|screens?)\b|\bvirtual production\b|\bminiatures?\b|\bforced perspective\b|\bfalse perspective\b|\brear[- ]project|\bin[- ]camera (?:effect|vfx|trick)/i]
];
// Product news and stages opening are not a film's technique
var NOISE=/\b(?:review(?:ed)?|price|pricing|ship(?:s|ping)|announc\w*|launch\w*|firmware|now available|pre-?order|unveil\w*|first look|teases?|opens?|studio launches|deal|discount|kit|buy|vs\.?|tickets?|screenings?|showtimes?|box office|mount\b|scholarship|students?)\b/i;
function famsOf(t){t=String(t||"");return FAMS.filter(function(f){return f[2].test(t)}).map(function(f){return f[0]})}
function isNoise(t){return NOISE.test(String(t||""))}

export { FAMS, famsOf, isNoise };
