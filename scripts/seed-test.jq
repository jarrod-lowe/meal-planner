# Builds the `make seed-test` TransactWriteItems request: one sample holiday,
# the user as its member, four attendees (two with a person note), a few
# one-off meals and a multi-day meal that use the sample catalogue's
# recipes (a few with cooks, one help yourself), some stock changes, two
# shopping trips and some purchases on the first (DESIGN §4). Run with
#   jq -n --arg table <table> --slurpfile user <admin-get-user JSON>
#      --rawfile random <928+ hex digits from /dev/urandom>
#      --slurpfile catalogue scripts/seed-catalogue.json -f scripts/seed-test.jq
# Dates and timestamps come from jq's clock, so it works the same on macOS
# and Linux.

# `n` as `width` lowercase hex digits, zero-padded.
def hex($width):
  [recurse(if . >= 16 then (. / 16 | floor) else empty end) | . % 16]
  | reverse
  | map("0123456789abcdef"[.:. + 1])
  | join("")
  | ("0" * ($width - length)) + .;

# A UUIDv7 from a Unix time in milliseconds and 32 random hex digits: version
# nibble 7 and variant bits 10.
def uuid7($millis; $rand):
  ($millis | hex(12)) as $t
  | ($rand[3:4] | explode[0] | (if . >= 97 then . - 87 else . - 48 end) % 4 + 8 | hex(1)) as $variant
  | "\($t[0:8])-\($t[8:12])-7\($rand[0:3])-\($variant)\($rand[4:7])-\($rand[7:19])";

def s: {S: .};

# The sample attendees, in order (sampleMeals refers to them by index), each
# with a person note or "" for none. A blank note is left off the item, as the
# Lambda stores it. Sam and Jordan eat at most mealtimes, so their notes show
# in the cooking view. Sam's is a markdown list; Jordan's matches the fifth day's breakfast without them.
def sampleAttendees: [
  {name: "Alex", note: ""},
  {name: "Sam", note: "- Hates mushrooms\n- *Loves* garlic"},
  {name: "Riley", note: ""},
  {name: "Jordan", note: "Out early on day 5, so skips breakfast"}
];

# Default mealtime times per slot (DESIGN §2.1).
def slotTime: {breakfast: "08:00", lunch: "12:30", dinner: "18:30"}[.];

# The sample meals: slot, name, the catalogue recipe (null for none), and its
# mealtimes, each a day of the holiday (0 is the start date), which attendees
# eat it, and optionally which cook it (COOKS.md) and whether it's help
# yourself. A meal's name is optional (DESIGN §2.2), so only the
# parallel meals have one: Dinner A and Dinner B on the second day show that a
# name still works, and the rest show by their recipe or slot. The third day's
# lunch has no recipe and no attendees, so it shows warnings; the breakfast on
# days 4 to 7 is a multi-day meal with one attendee away on day 5. Alex and Sam
# cook the first dinner, Jordan cooks Dinner A without eating it, Riley cooks
# the first day of the multi-day breakfast, and its third day is help
# yourself.
def sampleMeals: [
  {slot: "dinner", name: "", recipe: "Spaghetti bolognese", mealtimes: [{day: 0, attendees: [0, 1, 2, 3], cooks: [0, 1]}]},
  {slot: "breakfast", name: "", recipe: "Pancakes", mealtimes: [{day: 1, attendees: [0, 1, 2, 3]}]},
  {slot: "dinner", name: "Dinner A", recipe: "Chicken stir-fry", mealtimes: [{day: 1, attendees: [0, 1, 2], cooks: [3]}]},
  {slot: "dinner", name: "Dinner B", recipe: null, mealtimes: [{day: 1, attendees: [3]}]},
  {slot: "lunch", name: "", recipe: null, mealtimes: [{day: 2, attendees: []}]},
  {slot: "breakfast", name: "", recipe: "Big breakfast", mealtimes: [
    {day: 3, attendees: [0, 1, 2, 3], cooks: [2]},
    {day: 4, attendees: [0, 1, 2]},
    {day: 5, attendees: [0, 1, 2, 3], helpYourself: true},
    {day: 6, attendees: [0, 1, 2, 3]}
  ]}
];

# The sample manual stock changes (DESIGN §2.2): kind, a day of the holiday and
# a time, the catalogue ingredient, quantity and note. On the first morning,
# 500 g of spaghetti covers the first dinner's 400 g, so its shortfall is gone,
# and 1 can of chopped tomatoes only partly covers its 2, so it's short 1. On
# the second day the 100 g of spaghetti left over is removed.
def sampleStockChanges: [
  {kind: "add", day: 0, time: "09:00", ingredient: "Spaghetti", quantity: 500, note: "Brought from home"},
  {kind: "add", day: 0, time: "09:00", ingredient: "Chopped tomatoes", quantity: 1, note: "Brought from home"},
  {kind: "remove", day: 1, time: "13:00", ingredient: "Spaghetti", quantity: 100, note: "Kids had it for lunch"}
];

# The sample shopping trips (DESIGN §2.2): a name, a day of the holiday and a
# time, and the shop sections covered, in SHOP_SECTIONS order. Big shop, on the
# second morning, covers every section ($sections, from openapi.yaml's
# ShopSection enum), comes after the first dinner, so that dinner keeps its
# shortfalls and can show "Add a trip before this". Corner dairy, on the fifth
# morning, only does Bakery and Dairy: Big shop's list stops there for the
# bread, eggs and butter, but still buys everything else for the rest of the
# stay.
def sampleTrips: [
  {name: "Big shop", day: 1, time: "10:00",
    sections: $sections[0]},
  {name: "Corner dairy", day: 4, time: "09:00", sections: ["bakery", "dairy"]}
];

# The sample purchases (DESIGN §2.2): the trip by name, the catalogue
# ingredient and the quantity. A purchase takes its trip's time, so it has no
# `at` or note. Big shop stays planned, part way through: the chicken breast
# (450 g) and bacon (1250 g) are got in full, the eggs short (12 of 14), and
# 100 g of parmesan wasn't on the list. Finishing it shows the 2 eggs not
# bought, and the shortfall that creates.
def samplePurchases: [
  {trip: "Big shop", ingredient: "Chicken breast", quantity: 450},
  {trip: "Big shop", ingredient: "Bacon", quantity: 1250},
  {trip: "Big shop", ingredient: "Eggs", quantity: 12},
  {trip: "Big shop", ingredient: "Parmesan", quantity: 100}
];

($random | gsub("[^0-9a-f]"; "")) as $hex
| ($user[0].UserAttributes | map(select(.Name == "sub"))[0].Value
    // error("admin-get-user returned no sub")) as $sub
| ($catalogue[0].recipes | map({key: .name, value: .id}) | from_entries) as $recipeIds
| ($catalogue[0].ingredients | map({key: .name, value: .id}) | from_entries) as $ingredientIds
| (now * 1000 | floor) as $millis
| (sampleMeals | length) as $mealCount
# Where each meal's mealtime IDs start, after the meal IDs.
| (sampleMeals | reduce .[].mealtimes as $m ([5 + $mealCount]; . + [.[-1] + ($m | length)])) as $mealtimeStarts
# The stock change IDs come after the mealtime IDs.
| ($mealtimeStarts[-1]) as $stockStart
# Each ID's timestamp is one millisecond after the last, so the IDs sort in
# the order below: holiday, attendees, meals, mealtimes, stock changes, trips,
# then purchases.
| ($stockStart + (sampleStockChanges | length)) as $tripStart
| ($tripStart + (sampleTrips | length)) as $purchaseStart
| ($purchaseStart + (samplePurchases | length)) as $idCount
| if ($hex | length) < $idCount * 32 then error("need \($idCount * 32) random hex digits") else . end
| [range($idCount) | uuid7($millis + .; $hex[. * 32:(. + 1) * 32])] as $ids
| ($ids[0]) as $holidayId
| ($ids[1:5]) as $attendeeIds
| ($millis / 1000 | floor) as $seconds
| ($seconds + 14 * 86400) as $startSeconds
| ($seconds | strftime("%Y-%m-%dT%H:%M:%S")
    + "." + ($millis % 1000 | tostring | ("00" + .)[-3:]) + "Z") as $updatedAt
| {version: {N: "1"}, updatedAt: ($updatedAt | s), updatedBy: ($sub | s)} as $versioned
| ("HOLIDAY#" + $holidayId) as $pk
| def put: {Put: {TableName: $table, Item: (. + $versioned), ConditionExpression: "attribute_not_exists(PK)"}};
[
  ({
    PK: ($pk | s), SK: ("META" | s), type: ("holiday" | s),
    id: ($holidayId | s),
    name: ("Sample holiday" | s),
    timeZone: ("Pacific/Auckland" | s),
    startDate: ($startSeconds | strftime("%Y-%m-%d") | s),
    endDate: ($seconds + 20 * 86400 | strftime("%Y-%m-%d") | s)
  } | put),
  ({
    PK: ($pk | s), SK: ("MEMBER#" + $sub | s), type: ("member" | s),
    GSI1PK: ("USER#" + $sub | s), GSI1SK: ($pk | s),
    userSub: ($sub | s)
  } | put),
  ([sampleAttendees, $attendeeIds] | transpose[] as [$attendee, $id]
    | {
        PK: ($pk | s), SK: ("ATTENDEE#" + $id | s), type: ("attendee" | s),
        id: ($id | s), name: ($attendee.name | s)
      }
      + (if $attendee.note == "" then {} else {note: ($attendee.note | s)} end)
      | put),
  (sampleMeals | to_entries[] | .key as $i | .value
    | ($ids[5 + $i]) as $mealId
    | (.slot | slotTime) as $time
    | {
        PK: ($pk | s), SK: ("MEAL#" + $mealId | s), type: ("meal" | s),
        id: ($mealId | s),
        name: (.name | s),
        slot: (.slot | s),
        recipeId: (if .recipe == null then {NULL: true}
          else ($recipeIds[.recipe] // error("no catalogue recipe \(.recipe)")) | s end),
        mealtimes: {L: [.mealtimes | to_entries[] | .key as $j | .value | {M: ({
          id: ($ids[$mealtimeStarts[$i] + $j] | s),
          at: (($startSeconds + .day * 86400 | strftime("%Y-%m-%d")) + "T" + $time | s),
          attendeeIds: {L: [.attendees[] | $attendeeIds[.] | s]}
        }
        # Cooks and help yourself are stored only when set, as the Lambda
        # stores them (omitempty).
        + (if (.cooks // []) == [] then {} else {cookIds: {L: [.cooks[] | $attendeeIds[.] | s]}} end)
        + (if .helpYourself == true then {helpYourself: {BOOL: true}} else {} end))}]}
      } | put),
  (sampleStockChanges | to_entries[] | .key as $i | .value
    | ($ids[$stockStart + $i]) as $stockId
    | {
        PK: ($pk | s), SK: ("STOCK#" + $stockId | s), type: ("stockChange" | s),
        id: ($stockId | s),
        kind: (.kind | s),
        at: (($startSeconds + .day * 86400 | strftime("%Y-%m-%d")) + "T" + .time | s),
        ingredientId: (($ingredientIds[.ingredient] // error("no catalogue ingredient \(.ingredient)")) | s),
        quantity: {N: (.quantity | tostring)},
        note: (.note | s)
      } | put),
  (sampleTrips | to_entries[] | .key as $i | .value
    | ($ids[$tripStart + $i]) as $tripId
    | {
        PK: ($pk | s), SK: ("TRIP#" + $tripId | s), type: ("trip" | s),
        id: ($tripId | s),
        name: (.name | s),
        at: (($startSeconds + .day * 86400 | strftime("%Y-%m-%d")) + "T" + .time | s),
        sections: {L: [.sections[] | s]},
        status: ("planned" | s)
      } | put),
  (samplePurchases | to_entries[] | .key as $i | .value
    | ($ids[$purchaseStart + $i]) as $purchaseId
    | .trip as $trip
    | (sampleTrips | map(.name) | index($trip)
        // error("no sample trip \($trip)")) as $tripIndex
    | {
        PK: ($pk | s), SK: ("STOCK#" + $purchaseId | s), type: ("stockChange" | s),
        id: ($purchaseId | s),
        kind: ("purchase" | s),
        tripId: ($ids[$tripStart + $tripIndex] | s),
        ingredientId: (($ingredientIds[.ingredient] // error("no catalogue ingredient \(.ingredient)")) | s),
        quantity: {N: (.quantity | tostring)}
      } | put)
]
