// The names inside a credit line (js/people.js): every cinematographer apart, nothing else taken for a name
import assert from "node:assert/strict";
import { splitPeople, releaseDirectors } from "../js/people.js";
const full = "Alejandro González Iñárritu";
assert.deepEqual(releaseDirectors(["Alejandro G. Iñárritu", full]), [full]);
assert.deepEqual(releaseDirectors([full, "Alejandro G. Inarritu", "Other Director"]), [full, "Other Director"]);
const ambiguous = ["Alex J. Smith", "Alex John Smith", "Alex Jane Smith"];
assert.deepEqual(releaseDirectors(ambiguous), ambiguous);
const is = (s, L) => assert.deepEqual(splitPeople(s), L, s);
is("Timothy Grucza, Jeremy Gould, Nick Kraus", ["Timothy Grucza", "Jeremy Gould", "Nick Kraus"]);
is('"The End of Wondering" Justin Zweifach and Christoper LaMarca (HBO)', ["Justin Zweifach", "Christoper LaMarca"]);
is('"Our History" Christian Sprenger (Apple TV)', ["Christian Sprenger"]); is('Pete Konczal, ASC for "Isle of Joy" (Netflix)', ["Pete Konczal"]);
is("Michael Fimognari, ASC; Michael Wale, CSC & Maria Rusche", ["Michael Fimognari", "Michael Wale", "Maria Rusche"]);
is("Greig Fraser, ACS, ASC", ["Greig Fraser"]); is("Pepe Avila del Pino", ["Pepe Avila del Pino"]); is("홍경표", ["홍경표"]); is("Adam Newport-Berra / Drew Daniels", ["Adam Newport-Berra", "Drew Daniels"]);
is("Camera Team (Disney+)", []); is("Not listed", []); is("", []); is("James Laxton, James Laxton", ["James Laxton"]); is("Alexander Dynan", ["Alexander Dynan"]); is("Amanda Marsalis", ["Amanda Marsalis"]);
is("Name Surname Episode 5: Ice Melts", ["Name Surname"]);
console.log("test-people: all passed");
