package model

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/aws/aws-sdk-go-v2/feature/dynamodb/attributevalue"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb/types"
)

var versioned = Versioned{Version: 3, UpdatedAt: "2026-01-02T03:04:05.000Z", UpdatedBy: "sub-1"}

// jsonRoundTrip marshals v, checks the JSON, and unmarshals it into a new
// value of the same type.
func jsonRoundTrip[T any](t *testing.T, v T, want string) T {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatalf("Marshal() error = %v", err)
	}
	if string(b) != want {
		t.Errorf("JSON =\n %s\nwant\n %s", b, want)
	}
	var got T
	if err := json.Unmarshal(b, &got); err != nil {
		t.Fatalf("Unmarshal() error = %v", err)
	}
	return got
}

func TestHolidayJSON(t *testing.T) {
	h := Holiday{ID: "h1", Name: "Summer", TimeZone: "Pacific/Auckland", StartDate: "2026-12-20", EndDate: "2027-01-05", Versioned: versioned}
	h.SetKeys()
	got := jsonRoundTrip(t, h,
		`{"id":"h1","name":"Summer","timeZone":"Pacific/Auckland","startDate":"2026-12-20","endDate":"2027-01-05","version":3,"updatedAt":"2026-01-02T03:04:05.000Z","updatedBy":"sub-1"}`)
	h.StorageKeys = StorageKeys{}
	if !reflect.DeepEqual(got, h) {
		t.Errorf("round trip = %+v, want %+v", got, h)
	}
}

func TestMemberJSON(t *testing.T) {
	m := Member{UserSub: "sub-2", Versioned: versioned}
	m.SetKeys("h1")
	got := jsonRoundTrip(t, m, `{"userSub":"sub-2","version":3,"updatedAt":"2026-01-02T03:04:05.000Z","updatedBy":"sub-1"}`)
	m.StorageKeys = StorageKeys{}
	m.GSI1PK, m.GSI1SK = "", ""
	if !reflect.DeepEqual(got, m) {
		t.Errorf("round trip = %+v, want %+v", got, m)
	}
}

func TestAttendeeJSON(t *testing.T) {
	a := Attendee{ID: "a1", Name: "Sam", Versioned: versioned}
	a.SetKeys("h1")
	got := jsonRoundTrip(t, a, `{"id":"a1","name":"Sam","awayDates":[],"dietaryNeeds":[],"note":"","version":3,"updatedAt":"2026-01-02T03:04:05.000Z","updatedBy":"sub-1"}`)
	a.StorageKeys = StorageKeys{}
	a.AwayDates = []DateRange{} // none is written as an empty list
	a.DietaryNeeds = []DietaryNeed{}
	if !reflect.DeepEqual(got, a) {
		t.Errorf("round trip = %+v, want %+v", got, a)
	}
}

func TestInputJSON(t *testing.T) {
	hi := jsonRoundTrip(t, HolidayInput{Name: "S", TimeZone: "UTC", StartDate: "2026-01-01", EndDate: "2026-01-02", Version: 2},
		`{"name":"S","timeZone":"UTC","startDate":"2026-01-01","endDate":"2026-01-02","version":2}`)
	if hi.Version != 2 || hi.Name != "S" {
		t.Errorf("HolidayInput round trip = %+v", hi)
	}
	ai := jsonRoundTrip(t, AttendeeInput{Name: "Sam", Version: 0}, `{"name":"Sam","note":"","version":0}`)
	if ai.Name != "Sam" {
		t.Errorf("AttendeeInput round trip = %+v", ai)
	}
	mi := jsonRoundTrip(t, MemberInput{Version: 0}, `{"version":0}`)
	if mi.Version != 0 {
		t.Errorf("MemberInput round trip = %+v", mi)
	}
}

func TestHolidayFactsJSONEmptyArrays(t *testing.T) {
	f := HolidayFacts{Holiday: Holiday{ID: "h1"}}
	b, err := json.Marshal(f)
	if err != nil {
		t.Fatalf("Marshal() error = %v", err)
	}
	for _, field := range []string{`"attendees":[]`, `"meals":[]`, `"trips":[]`, `"stockChanges":[]`, `"members":[]`} {
		if !strings.Contains(string(b), field) {
			t.Errorf("JSON %s lacks %s", b, field)
		}
	}
	if strings.Contains(string(b), "PK") {
		t.Errorf("JSON %s contains storage keys", b)
	}
	var got HolidayFacts
	if err := json.Unmarshal(b, &got); err != nil {
		t.Fatalf("Unmarshal() error = %v", err)
	}
	if got.Holiday.ID != "h1" {
		t.Errorf("Holiday.ID = %q, want h1", got.Holiday.ID)
	}
}

func TestHolidayFactsJSONWithItems(t *testing.T) {
	f := HolidayFacts{
		Holiday:   Holiday{ID: "h1"},
		Attendees: []Attendee{{ID: "a1", Name: "Sam"}},
		Members:   []Member{{UserSub: "s1"}},
	}
	b, err := json.Marshal(f)
	if err != nil {
		t.Fatalf("Marshal() error = %v", err)
	}
	var got HolidayFacts
	if err := json.Unmarshal(b, &got); err != nil {
		t.Fatalf("Unmarshal() error = %v", err)
	}
	if len(got.Attendees) != 1 || got.Attendees[0].Name != "Sam" || len(got.Members) != 1 || got.Members[0].UserSub != "s1" {
		t.Errorf("round trip = %+v", got)
	}
}

func TestDynamoDBAttributes(t *testing.T) {
	m := Member{UserSub: "sub-2", Versioned: versioned}
	m.SetKeys("h1")
	av, err := attributevalue.MarshalMap(m)
	if err != nil {
		t.Fatalf("MarshalMap() error = %v", err)
	}
	want := map[string]string{
		"PK": "HOLIDAY#h1", "SK": "MEMBER#sub-2", "type": "member",
		"GSI1PK": "USER#sub-2", "GSI1SK": "HOLIDAY#h1",
		"userSub": "sub-2", "updatedAt": "2026-01-02T03:04:05.000Z", "updatedBy": "sub-1",
	}
	for k, v := range want {
		var got string
		if err := attributevalue.Unmarshal(av[k], &got); err != nil || got != v {
			t.Errorf("attribute %s = %q (%v), want %q", k, got, err, v)
		}
	}
	if _, ok := av["version"]; !ok {
		t.Errorf("no version attribute in %v", av)
	}
	var back Member
	if err := attributevalue.UnmarshalMap(av, &back); err != nil {
		t.Fatalf("UnmarshalMap() error = %v", err)
	}
	if !reflect.DeepEqual(back, m) {
		t.Errorf("DynamoDB round trip = %+v, want %+v", back, m)
	}

	a := Attendee{ID: "a1", Name: "Sam"}
	a.SetKeys("h1")
	av, err = attributevalue.MarshalMap(a)
	if err != nil {
		t.Fatalf("MarshalMap() error = %v", err)
	}
	if _, ok := av["GSI1PK"]; ok {
		t.Errorf("attendee has GSI1PK")
	}
	if a.SK != "ATTENDEE#a1" || a.Type != "attendee" {
		t.Errorf("attendee keys = %+v", a.StorageKeys)
	}

	h := Holiday{ID: "h1"}
	h.SetKeys()
	if h.PK != "HOLIDAY#h1" || h.SK != "META" || h.Type != "holiday" {
		t.Errorf("holiday keys = %+v", h.StorageKeys)
	}
}

func TestIngredientJSON(t *testing.T) {
	i := Ingredient{ID: "i1", Name: "Sugar", Unit: "g", ShopSection: ShopSectionPantry, Deleted: true, Versioned: versioned}
	i.SetKeys()
	if i.PK != "CATALOGUE" || i.SK != "INGREDIENT#i1" || i.Type != "ingredient" {
		t.Errorf("ingredient keys = %+v", i.StorageKeys)
	}
	got := jsonRoundTrip(t, i,
		`{"id":"i1","name":"Sugar","unit":"g","shopSection":"pantry","deleted":true,"version":3,"updatedAt":"2026-01-02T03:04:05.000Z","updatedBy":"sub-1"}`)
	i.StorageKeys = StorageKeys{}
	if !reflect.DeepEqual(got, i) {
		t.Errorf("round trip = %+v, want %+v", got, i)
	}

	keeps := 3
	i.KeepsDays = &keeps
	got = jsonRoundTrip(t, i,
		`{"id":"i1","name":"Sugar","unit":"g","shopSection":"pantry","keepsDays":3,"deleted":true,"version":3,"updatedAt":"2026-01-02T03:04:05.000Z","updatedBy":"sub-1"}`)
	if got.KeepsDays == nil || *got.KeepsDays != 3 {
		t.Errorf("round trip keepsDays = %v, want 3", got.KeepsDays)
	}
}

func TestRecipeJSON(t *testing.T) {
	r := Recipe{ID: "r1", Name: "Pancakes", Servings: 4, Lines: []RecipeLine{{IngredientID: "i1", Quantity: 1.5}},
		Notes: "Mix.", Versioned: versioned}
	r.SetKeys()
	if r.PK != "CATALOGUE" || r.SK != "RECIPE#r1" || r.Type != "recipe" {
		t.Errorf("recipe keys = %+v", r.StorageKeys)
	}
	got := jsonRoundTrip(t, r,
		`{"id":"r1","name":"Pancakes","servings":4,"lines":[{"ingredientId":"i1","quantity":1.5}],"notes":"Mix.","suitability":{},"tags":[],"deleted":false,"version":3,"updatedAt":"2026-01-02T03:04:05.000Z","updatedBy":"sub-1"}`)
	r.StorageKeys = StorageKeys{}
	r.Suitability = map[DietaryNeed]Suitability{} // none is written as an empty object
	r.Tags = []string{}                           // none is written as an empty array
	if !reflect.DeepEqual(got, r) {
		t.Errorf("round trip = %+v, want %+v", got, r)
	}
	// A recipe with no lines writes an empty array, never null.
	empty := jsonRoundTrip(t, Recipe{ID: "r2"},
		`{"id":"r2","name":"","servings":0,"lines":[],"notes":"","suitability":{},"tags":[],"deleted":false,"version":0,"updatedAt":"","updatedBy":""}`)
	if empty.ID != "r2" {
		t.Errorf("round trip = %+v", empty)
	}
	var p *Recipe = &r
	if b, _ := json.Marshal(p); !strings.Contains(string(b), `"lines":[{`) {
		t.Errorf("pointer JSON = %s", b)
	}
}

func TestRecipeDynamoDBRoundTrip(t *testing.T) {
	for _, r := range []Recipe{
		{ID: "r1", Name: "Pancakes", Servings: 2, Lines: []RecipeLine{{IngredientID: "i1", Quantity: 0.25}}, Deleted: true, Versioned: versioned},
		{ID: "r2", Name: "Nothing", Servings: 1, Versioned: versioned},
	} {
		r.SetKeys()
		av, err := attributevalue.MarshalMap(r)
		if err != nil {
			t.Fatalf("MarshalMap() error = %v", err)
		}
		for _, attr := range []string{"PK", "SK", "type", "id", "name", "servings", "lines", "notes", "deleted", "version"} {
			if _, ok := av[attr]; !ok {
				t.Errorf("%s: no %s attribute in %v", r.ID, attr, av)
			}
		}
		var back Recipe
		if err := attributevalue.UnmarshalMap(av, &back); err != nil {
			t.Fatalf("UnmarshalMap() error = %v", err)
		}
		if back.ID != r.ID || back.Deleted != r.Deleted || len(back.Lines) != len(r.Lines) || back.PK != "CATALOGUE" {
			t.Errorf("DynamoDB round trip = %+v, want %+v", back, r)
		}
	}
}

func TestCatalogueJSONEmptyArrays(t *testing.T) {
	b, err := json.Marshal(Catalogue{})
	if err != nil {
		t.Fatalf("Marshal() error = %v", err)
	}
	if string(b) != `{"recipes":[],"ingredients":[]}` {
		t.Errorf("JSON = %s", b)
	}
	c := Catalogue{Recipes: []Recipe{{ID: "r1"}}, Ingredients: []Ingredient{{ID: "i1", ShopSection: ShopSectionOther}}}
	c.Recipes[0].SetKeys()
	b, err = json.Marshal(c)
	if err != nil {
		t.Fatalf("Marshal() error = %v", err)
	}
	if strings.Contains(string(b), "PK") || !strings.Contains(string(b), `"lines":[]`) || !strings.Contains(string(b), `"shopSection":"other"`) {
		t.Errorf("JSON = %s", b)
	}
}

func TestCatalogueInputJSON(t *testing.T) {
	ri := jsonRoundTrip(t, RecipeInput{Name: "P", Servings: 2, Lines: []RecipeLine{{IngredientID: "i1", Quantity: 3}}, Notes: "n", Tags: []string{"BBQ"}, Deleted: true, Version: 4},
		`{"name":"P","servings":2,"lines":[{"ingredientId":"i1","quantity":3}],"notes":"n","tags":["BBQ"],"deleted":true,"version":4}`)
	if ri.Version != 4 || !ri.Deleted || len(ri.Lines) != 1 {
		t.Errorf("RecipeInput round trip = %+v", ri)
	}
	ii := jsonRoundTrip(t, IngredientInput{Name: "Milk", Unit: "l", ShopSection: ShopSectionDairy, Version: 0},
		`{"name":"Milk","unit":"l","shopSection":"dairy","deleted":false,"version":0}`)
	if ii.ShopSection != ShopSectionDairy {
		t.Errorf("IngredientInput round trip = %+v", ii)
	}
}

func TestShopSectionsOrder(t *testing.T) {
	want := []ShopSection{"produce", "bakery", "meat-fish", "dairy", "chilled", "frozen", "pantry", "drinks", "household", "corner-shop", "other"}
	if !reflect.DeepEqual(ShopSections, want) {
		t.Errorf("ShopSections = %v, want %v", ShopSections, want)
	}
}

func TestMealSlotsOrder(t *testing.T) {
	want := []MealSlot{"breakfast", "lunch", "dinner", "snacks", "other"}
	if !reflect.DeepEqual(MealSlots, want) {
		t.Errorf("MealSlots = %v, want %v", MealSlots, want)
	}
}

func TestMealJSON(t *testing.T) {
	recipe := "r1"
	m := Meal{ID: "m1", Name: "1 Jan Dinner", Slot: MealSlotDinner, RecipeID: &recipe,
		Mealtimes: []Mealtime{{ID: "t1", At: "2027-01-01T18:00", AttendeeIDs: []string{"a1", "a2"}, CookIDs: []string{"a3"}}}, Versioned: versioned}
	m.SetKeys("h1")
	if m.PK != "HOLIDAY#h1" || m.SK != "MEAL#m1" || m.Type != "meal" {
		t.Errorf("meal keys = %+v", m.StorageKeys)
	}
	got := jsonRoundTrip(t, m,
		`{"id":"m1","name":"1 Jan Dinner","slot":"dinner","recipeId":"r1","mealtimes":[{"id":"t1","at":"2027-01-01T18:00","attendeeIds":["a1","a2"],"cookIds":["a3"],"helpYourself":false}],"version":3,"updatedAt":"2026-01-02T03:04:05.000Z","updatedBy":"sub-1"}`)
	m.StorageKeys = StorageKeys{}
	if !reflect.DeepEqual(got, m) {
		t.Errorf("round trip = %+v, want %+v", got, m)
	}

	// No recipe is written as null, and no attendees as an empty array.
	none := Meal{ID: "m2", Name: "Snacks", Slot: MealSlotSnacks, Mealtimes: []Mealtime{{ID: "t2", At: "2027-01-02T15:00"}}}
	got = jsonRoundTrip(t, none,
		`{"id":"m2","name":"Snacks","slot":"snacks","recipeId":null,"mealtimes":[{"id":"t2","at":"2027-01-02T15:00","attendeeIds":[],"cookIds":[],"helpYourself":false}],"version":0,"updatedAt":"","updatedBy":""}`)
	if got.RecipeID != nil || got.Mealtimes[0].AttendeeIDs == nil || got.Mealtimes[0].CookIDs == nil {
		t.Errorf("round trip = %+v", got)
	}
	var p = &none
	if b, _ := json.Marshal(p); !strings.Contains(string(b), `"attendeeIds":[],"cookIds":[],"helpYourself":false`) || !strings.Contains(string(b), `"recipeId":null`) {
		t.Errorf("pointer JSON = %s", b)
	}
}

func TestMealDynamoDBRoundTrip(t *testing.T) {
	recipe := "r1"
	for _, m := range []Meal{
		{ID: "m1", Name: "Dinner", Slot: MealSlotDinner, RecipeID: &recipe,
			Mealtimes: []Mealtime{{ID: "t1", At: "2027-01-01T18:00", AttendeeIDs: []string{"a1"}}}, Versioned: versioned},
		{ID: "m2", Name: "Lunch", Slot: MealSlotLunch,
			Mealtimes: []Mealtime{{ID: "t2", At: "2027-01-01T12:00", AttendeeIDs: []string{}}}, Versioned: versioned},
	} {
		m.SetKeys("h1")
		av, err := attributevalue.MarshalMap(m)
		if err != nil {
			t.Fatalf("MarshalMap() error = %v", err)
		}
		for _, attr := range []string{"PK", "SK", "type", "id", "name", "slot", "recipeId", "mealtimes", "version"} {
			if _, ok := av[attr]; !ok {
				t.Errorf("%s: no %s attribute in %v", m.ID, attr, av)
			}
		}
		var back Meal
		if err := attributevalue.UnmarshalMap(av, &back); err != nil {
			t.Fatalf("UnmarshalMap() error = %v", err)
		}
		if (back.RecipeID == nil) != (m.RecipeID == nil) || (back.RecipeID != nil && *back.RecipeID != recipe) {
			t.Errorf("%s: recipeId = %v, want %v", m.ID, back.RecipeID, m.RecipeID)
		}
		if back.SK != "MEAL#"+m.ID || len(back.Mealtimes) != 1 || back.Mealtimes[0].At != m.Mealtimes[0].At {
			t.Errorf("DynamoDB round trip = %+v, want %+v", back, m)
		}
	}
}

func TestMealInputJSON(t *testing.T) {
	var in MealInput
	if err := json.Unmarshal([]byte(`{"name":"D","slot":"dinner","recipeId":null,"mealtimes":[{"id":"t1","at":"2027-01-01T18:00","attendeeIds":["a1"],"cookIds":["a2"]}],"version":2}`), &in); err != nil {
		t.Fatalf("Unmarshal() error = %v", err)
	}
	if in.Name != "D" || in.Slot != MealSlotDinner || in.RecipeID != nil || len(in.Mealtimes) != 1 || in.Version != 2 ||
		!reflect.DeepEqual(in.Mealtimes[0].CookIDs, []string{"a2"}) {
		t.Errorf("MealInput = %+v", in)
	}
	if err := json.Unmarshal([]byte(`{"recipeId":"r1"}`), &in); err != nil || in.RecipeID == nil || *in.RecipeID != "r1" {
		t.Errorf("MealInput recipeId = %v (%v)", in.RecipeID, err)
	}
}

func TestHolidayFactsJSONWithMeals(t *testing.T) {
	f := HolidayFacts{Holiday: Holiday{ID: "h1"}, Meals: []Meal{{ID: "m1", Slot: MealSlotOther, Mealtimes: []Mealtime{{ID: "t1"}}}}}
	b, err := json.Marshal(f)
	if err != nil {
		t.Fatalf("Marshal() error = %v", err)
	}
	if !strings.Contains(string(b), `"meals":[{"id":"m1","name":"","slot":"other","recipeId":null,"mealtimes":[{"id":"t1","at":"","attendeeIds":[],"cookIds":[],"helpYourself":false}]`) {
		t.Errorf("JSON = %s", b)
	}
	var got HolidayFacts
	if err := json.Unmarshal(b, &got); err != nil || len(got.Meals) != 1 || got.Meals[0].ID != "m1" {
		t.Errorf("round trip = %+v (%v)", got, err)
	}
}

func TestStockChangeKinds(t *testing.T) {
	want := []StockChangeKind{"add", "remove", "purchase", "notGetting"}
	if !reflect.DeepEqual(StockChangeKinds, want) {
		t.Errorf("StockChangeKinds = %v, want %v", StockChangeKinds, want)
	}
}

func TestStockChangeJSON(t *testing.T) {
	s := StockChange{ID: "s1", Kind: StockChangeAdd, At: "2027-01-01T09:00", IngredientID: "i1", Quantity: 2.5,
		Note: "Brought from home", Versioned: versioned}
	s.SetKeys("h1")
	if s.PK != "HOLIDAY#h1" || s.SK != "STOCK#s1" || s.Type != "stockChange" {
		t.Errorf("stock change keys = %+v", s.StorageKeys)
	}
	got := jsonRoundTrip(t, s,
		`{"id":"s1","kind":"add","at":"2027-01-01T09:00","ingredientId":"i1","quantity":2.5,"note":"Brought from home","version":3,"updatedAt":"2026-01-02T03:04:05.000Z","updatedBy":"sub-1"}`)
	s.StorageKeys = StorageKeys{}
	if !reflect.DeepEqual(got, s) {
		t.Errorf("round trip = %+v, want %+v", got, s)
	}

	// No note is left out.
	none := StockChange{ID: "s2", Kind: StockChangeRemove, At: "2027-01-02T10:00", IngredientID: "i1", Quantity: 1, Versioned: versioned}
	got = jsonRoundTrip(t, none,
		`{"id":"s2","kind":"remove","at":"2027-01-02T10:00","ingredientId":"i1","quantity":1,"version":3,"updatedAt":"2026-01-02T03:04:05.000Z","updatedBy":"sub-1"}`)
	if !reflect.DeepEqual(got, none) {
		t.Errorf("round trip = %+v, want %+v", got, none)
	}
}

func TestStockChangeDynamoDBRoundTrip(t *testing.T) {
	for _, s := range []StockChange{
		{ID: "s1", Kind: StockChangeAdd, At: "2027-01-01T09:00", IngredientID: "i1", Quantity: 2, Note: "n", Versioned: versioned},
		{ID: "s2", Kind: StockChangeRemove, At: "2027-01-01T09:00", IngredientID: "i1", Quantity: 1, Versioned: versioned},
	} {
		s.SetKeys("h1")
		av, err := attributevalue.MarshalMap(s)
		if err != nil {
			t.Fatalf("MarshalMap() error = %v", err)
		}
		for _, attr := range []string{"PK", "SK", "type", "id", "kind", "at", "ingredientId", "quantity", "version"} {
			if _, ok := av[attr]; !ok {
				t.Errorf("%s: no %s attribute in %v", s.ID, attr, av)
			}
		}
		if _, ok := av["tripId"]; ok {
			t.Errorf("%s: a manual change has a tripId attribute: %v", s.ID, av)
		}
		if _, ok := av["note"]; ok != (s.Note != "") {
			t.Errorf("%s: note attribute present = %v, want %v", s.ID, ok, s.Note != "")
		}
		var back StockChange
		if err := attributevalue.UnmarshalMap(av, &back); err != nil {
			t.Fatalf("UnmarshalMap() error = %v", err)
		}
		if !reflect.DeepEqual(back, s) {
			t.Errorf("DynamoDB round trip = %+v, want %+v", back, s)
		}
	}
}

func TestStockChangeInputJSON(t *testing.T) {
	var in StockChangeInput
	if err := json.Unmarshal([]byte(`{"kind":"remove","at":"2027-01-01T18:00","ingredientId":"i1","quantity":3,"note":"spilt","version":2}`), &in); err != nil {
		t.Fatalf("Unmarshal() error = %v", err)
	}
	want := StockChangeInput{Kind: StockChangeRemove, At: "2027-01-01T18:00", IngredientID: "i1", Quantity: 3, Note: "spilt", Version: 2}
	if in != want {
		t.Errorf("StockChangeInput = %+v, want %+v", in, want)
	}
	var bare StockChangeInput
	if err := json.Unmarshal([]byte(`{"kind":"add","at":"2027-01-01T18:00","ingredientId":"i1","quantity":1,"version":0}`), &bare); err != nil || bare.Note != "" {
		t.Errorf("StockChangeInput without note = %+v (%v)", bare, err)
	}
}

func TestHolidayFactsJSONWithStockChanges(t *testing.T) {
	f := HolidayFacts{Holiday: Holiday{ID: "h1"},
		StockChanges: []StockChange{{ID: "s1", Kind: StockChangeAdd, At: "2027-01-01T09:00", IngredientID: "i1", Quantity: 1}}}
	b, err := json.Marshal(f)
	if err != nil {
		t.Fatalf("Marshal() error = %v", err)
	}
	if !strings.Contains(string(b), `"stockChanges":[{"id":"s1","kind":"add","at":"2027-01-01T09:00","ingredientId":"i1","quantity":1,"version":0`) {
		t.Errorf("JSON = %s", b)
	}
	var got HolidayFacts
	if err := json.Unmarshal(b, &got); err != nil || len(got.StockChanges) != 1 || got.StockChanges[0].Kind != StockChangeAdd {
		t.Errorf("round trip = %+v (%v)", got, err)
	}
}

func TestTripStatuses(t *testing.T) {
	if TripPlanned != "planned" || TripDone != "done" {
		t.Errorf("trip statuses = %q, %q", TripPlanned, TripDone)
	}
}

func TestShoppingTripJSON(t *testing.T) {
	trip := ShoppingTrip{ID: "t1", Name: "Corner dairy", At: "2027-01-02T09:00",
		Sections: []ShopSection{ShopSectionDairy, ShopSectionBakery}, Status: TripPlanned, Versioned: versioned}
	trip.SetKeys("h1")
	if trip.PK != "HOLIDAY#h1" || trip.SK != "TRIP#t1" || trip.Type != "trip" {
		t.Errorf("trip keys = %+v", trip.StorageKeys)
	}
	got := jsonRoundTrip(t, trip,
		`{"id":"t1","name":"Corner dairy","at":"2027-01-02T09:00","sections":["dairy","bakery"],"status":"planned","version":3,"updatedAt":"2026-01-02T03:04:05.000Z","updatedBy":"sub-1"}`)
	trip.StorageKeys = StorageKeys{}
	if !reflect.DeepEqual(got, trip) {
		t.Errorf("round trip = %+v, want %+v", got, trip)
	}

	// Nil sections are written as an empty array, never null.
	bare := ShoppingTrip{ID: "t2", Name: "Big shop", At: "2027-01-01T10:00", Status: TripDone}
	b, err := json.Marshal(bare)
	if err != nil {
		t.Fatalf("Marshal() error = %v", err)
	}
	if !strings.Contains(string(b), `"sections":[]`) || !strings.Contains(string(b), `"status":"done"`) {
		t.Errorf("JSON = %s", b)
	}
}

func TestShoppingTripDynamoDBRoundTrip(t *testing.T) {
	trip := ShoppingTrip{ID: "t1", Name: "Big shop", At: "2027-01-01T10:00",
		Sections: []ShopSection{ShopSectionFrozen, ShopSectionProduce, ShopSectionOther}, Status: TripPlanned, Versioned: versioned}
	trip.SetKeys("h1")
	av, err := attributevalue.MarshalMap(trip)
	if err != nil {
		t.Fatalf("MarshalMap() error = %v", err)
	}
	for _, attr := range []string{"PK", "SK", "type", "id", "name", "at", "sections", "status", "version", "updatedAt", "updatedBy"} {
		if _, ok := av[attr]; !ok {
			t.Errorf("no %s attribute in %v", attr, av)
		}
	}
	var back ShoppingTrip
	if err := attributevalue.UnmarshalMap(av, &back); err != nil {
		t.Fatalf("UnmarshalMap() error = %v", err)
	}
	if !reflect.DeepEqual(back, trip) {
		t.Errorf("DynamoDB round trip = %+v, want %+v", back, trip)
	}
}

func TestTripInputJSON(t *testing.T) {
	var in TripInput
	if err := json.Unmarshal([]byte(`{"name":"Corner dairy","at":"2027-01-02T09:00","sections":["dairy","bakery"],"status":"planned","version":2}`), &in); err != nil {
		t.Fatalf("Unmarshal() error = %v", err)
	}
	want := TripInput{Name: "Corner dairy", At: "2027-01-02T09:00", Sections: []ShopSection{ShopSectionDairy, ShopSectionBakery},
		Status: TripPlanned, Version: 2}
	if !reflect.DeepEqual(in, want) {
		t.Errorf("TripInput = %+v, want %+v", in, want)
	}
}

func TestHolidayFactsJSONWithTrips(t *testing.T) {
	f := HolidayFacts{Holiday: Holiday{ID: "h1"},
		Trips: []ShoppingTrip{{ID: "t1", Name: "Big shop", At: "2027-01-01T10:00", Sections: []ShopSection{ShopSectionPantry}, Status: TripPlanned}}}
	b, err := json.Marshal(f)
	if err != nil {
		t.Fatalf("Marshal() error = %v", err)
	}
	if !strings.Contains(string(b), `"trips":[{"id":"t1","name":"Big shop","at":"2027-01-01T10:00","sections":["pantry"],"status":"planned","version":0`) {
		t.Errorf("JSON = %s", b)
	}
	var got HolidayFacts
	if err := json.Unmarshal(b, &got); err != nil || len(got.Trips) != 1 || got.Trips[0].Name != "Big shop" ||
		!reflect.DeepEqual(got.Trips[0].Sections, []ShopSection{ShopSectionPantry}) {
		t.Errorf("round trip = %+v (%v)", got, err)
	}
}

func TestPurchaseJSON(t *testing.T) {
	p := StockChange{ID: "s3", Kind: StockChangePurchase, TripID: "t1", IngredientID: "i1", Quantity: 4, Versioned: versioned}
	got := jsonRoundTrip(t, p,
		`{"id":"s3","kind":"purchase","tripId":"t1","ingredientId":"i1","quantity":4,"version":3,"updatedAt":"2026-01-02T03:04:05.000Z","updatedBy":"sub-1"}`)
	if !reflect.DeepEqual(got, p) {
		t.Errorf("round trip = %+v, want %+v", got, p)
	}
}

func TestPurchaseDynamoDBRoundTrip(t *testing.T) {
	p := StockChange{ID: "s3", Kind: StockChangePurchase, TripID: "t1", IngredientID: "i1", Quantity: 4, Versioned: versioned}
	p.SetKeys("h1")
	av, err := attributevalue.MarshalMap(p)
	if err != nil {
		t.Fatalf("MarshalMap() error = %v", err)
	}
	if _, ok := av[StockTripAttribute]; !ok {
		t.Errorf("no %s attribute in %v", StockTripAttribute, av)
	}
	for _, attr := range []string{"at", "note"} {
		if _, ok := av[attr]; ok {
			t.Errorf("purchase has a %s attribute: %v", attr, av)
		}
	}
	var back StockChange
	if err := attributevalue.UnmarshalMap(av, &back); err != nil {
		t.Fatalf("UnmarshalMap() error = %v", err)
	}
	if !reflect.DeepEqual(back, p) {
		t.Errorf("DynamoDB round trip = %+v, want %+v", back, p)
	}
}

func TestPurchaseInputJSON(t *testing.T) {
	var in StockChangeInput
	if err := json.Unmarshal([]byte(`{"kind":"purchase","tripId":"t1","ingredientId":"i1","quantity":4,"version":0}`), &in); err != nil {
		t.Fatalf("Unmarshal() error = %v", err)
	}
	want := StockChangeInput{Kind: StockChangePurchase, TripID: "t1", IngredientID: "i1", Quantity: 4}
	if in != want {
		t.Errorf("StockChangeInput = %+v, want %+v", in, want)
	}
}

func TestRecipeTagsJSON(t *testing.T) {
	r := Recipe{ID: "r1", Name: "Ribs", Servings: 4, Lines: []RecipeLine{}, Tags: []string{"BBQ", "quick"}, Versioned: versioned}
	got := jsonRoundTrip(t, r,
		`{"id":"r1","name":"Ribs","servings":4,"lines":[],"notes":"","suitability":{},"tags":["BBQ","quick"],"deleted":false,"version":3,"updatedAt":"2026-01-02T03:04:05.000Z","updatedBy":"sub-1"}`)
	if !reflect.DeepEqual(got.Tags, r.Tags) {
		t.Errorf("tags = %v, want %v", got.Tags, r.Tags)
	}
	// No tags are written as an empty array, never null.
	if b, _ := json.Marshal(Recipe{ID: "r2"}); !strings.Contains(string(b), `"tags":[]`) {
		t.Errorf("JSON = %s", b)
	}
}

func TestRecipeInputTagsJSON(t *testing.T) {
	var in RecipeInput
	if err := json.Unmarshal([]byte(`{"name":"Ribs","servings":4,"tags":["BBQ"],"version":1}`), &in); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(in.Tags, []string{"BBQ"}) {
		t.Errorf("tags = %v", in.Tags)
	}
}

func TestRecipeTagsDynamoDBRoundTrip(t *testing.T) {
	r := Recipe{ID: "r1", Name: "Ribs", Servings: 4, Tags: []string{"BBQ", "quick"}, Versioned: versioned}
	r.SetKeys()
	av, err := attributevalue.MarshalMap(r)
	if err != nil {
		t.Fatal(err)
	}
	list, ok := av["tags"].(*types.AttributeValueMemberL)
	if !ok || len(list.Value) != 2 {
		t.Fatalf("tags attribute = %#v, want a list of 2", av["tags"])
	}
	if s, ok := list.Value[0].(*types.AttributeValueMemberS); !ok || s.Value != "BBQ" {
		t.Errorf("tags[0] = %#v, want S BBQ", list.Value[0])
	}
	var back Recipe
	if err := attributevalue.UnmarshalMap(av, &back); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(back.Tags, r.Tags) {
		t.Errorf("tags = %v, want %v", back.Tags, r.Tags)
	}
}

// A recipe stored before tags existed has no tags attribute: it reads back
// with none, written as an empty array in JSON.
func TestRecipeWithoutTagsInDynamoDB(t *testing.T) {
	old := Recipe{ID: "r1", Name: "Ribs", Servings: 4, Versioned: versioned}
	old.SetKeys()
	av, err := attributevalue.MarshalMap(old)
	if err != nil {
		t.Fatal(err)
	}
	delete(av, "tags")
	var back Recipe
	if err := attributevalue.UnmarshalMap(av, &back); err != nil {
		t.Fatal(err)
	}
	if len(back.Tags) != 0 {
		t.Errorf("tags = %v, want none", back.Tags)
	}
	if b, _ := json.Marshal(back); !strings.Contains(string(b), `"tags":[]`) {
		t.Errorf("JSON = %s", b)
	}
}

// An empty tag list is stored as an empty list, not NULL.
func TestRecipeEmptyTagsInDynamoDB(t *testing.T) {
	av, err := attributevalue.MarshalMap(Recipe{ID: "r1", Tags: []string{}})
	if err != nil {
		t.Fatal(err)
	}
	if list, ok := av["tags"].(*types.AttributeValueMemberL); !ok || len(list.Value) != 0 {
		t.Errorf("tags attribute = %#v, want an empty list", av["tags"])
	}
}

// A person note survives a DynamoDB round trip, line breaks and all.
func TestAttendeeNoteDynamoDBRoundTrip(t *testing.T) {
	a := Attendee{ID: "a1", Name: "Sam", Note: "hates mushrooms\narrives late", Versioned: versioned}
	a.SetKeys("h1")
	av, err := attributevalue.MarshalMap(a)
	if err != nil {
		t.Fatal(err)
	}
	if s, ok := av["note"].(*types.AttributeValueMemberS); !ok || s.Value != a.Note {
		t.Fatalf("note attribute = %#v, want the note as a string", av["note"])
	}
	var back Attendee
	if err := attributevalue.UnmarshalMap(av, &back); err != nil {
		t.Fatal(err)
	}
	if back.Note != a.Note {
		t.Errorf("note = %q, want %q", back.Note, a.Note)
	}
}

// A blank note has no attribute, and an attendee stored before notes existed
// reads back with an empty note, which JSON still includes.
func TestAttendeeWithoutNoteInDynamoDB(t *testing.T) {
	a := Attendee{ID: "a1", Name: "Sam", Versioned: versioned}
	a.SetKeys("h1")
	av, err := attributevalue.MarshalMap(a)
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := av["note"]; ok {
		t.Errorf("note attribute in %v, want none", av)
	}
	var back Attendee
	if err := attributevalue.UnmarshalMap(av, &back); err != nil {
		t.Fatal(err)
	}
	b, err := json.Marshal(back)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(b), `"note":""`) {
		t.Errorf("JSON = %s, want an empty note", b)
	}
}

func TestAttendeeInputNoteJSON(t *testing.T) {
	var in AttendeeInput
	if err := json.Unmarshal([]byte(`{"name":"Sam","note":"needs the high chair","version":1}`), &in); err != nil {
		t.Fatal(err)
	}
	if in.Note != "needs the high chair" {
		t.Errorf("note = %q", in.Note)
	}
}

// A mealtime's cooks are stored as a list when there are any, and no
// attribute when nil (the holidays Lambda stores an empty list as nil); one
// stored before cooks reads back with none.
func TestMealtimeCooksDynamoDB(t *testing.T) {
	cooked := Mealtime{ID: "t1", At: "2027-01-01T18:00", AttendeeIDs: []string{"a1"}, CookIDs: []string{"a2", "a1"}}
	av, err := attributevalue.Marshal(cooked)
	if err != nil {
		t.Fatalf("Marshal() error = %v", err)
	}
	cooks, ok := av.(*types.AttributeValueMemberM).Value["cookIds"].(*types.AttributeValueMemberL)
	if !ok || len(cooks.Value) != 2 {
		t.Fatalf("cookIds attribute = %#v, want a list of two", av)
	}
	if s, ok := cooks.Value[0].(*types.AttributeValueMemberS); !ok || s.Value != "a2" {
		t.Errorf("cookIds[0] = %#v, want S a2", cooks.Value[0])
	}
	var back Mealtime
	if err := attributevalue.Unmarshal(av, &back); err != nil || !reflect.DeepEqual(back, cooked) {
		t.Errorf("round trip = %+v (%v), want %+v", back, err, cooked)
	}

	av, err = attributevalue.Marshal(Mealtime{ID: "t2", At: "2027-01-01T12:00", AttendeeIDs: []string{}})
	if err != nil {
		t.Fatalf("Marshal() error = %v", err)
	}
	if _, has := av.(*types.AttributeValueMemberM).Value["cookIds"]; has {
		t.Errorf("stored a cookIds attribute in %#v", av)
	}

	old := &types.AttributeValueMemberM{Value: map[string]types.AttributeValue{
		"id":          &types.AttributeValueMemberS{Value: "t3"},
		"at":          &types.AttributeValueMemberS{Value: "2027-01-01T08:00"},
		"attendeeIds": &types.AttributeValueMemberL{Value: []types.AttributeValue{}},
	}}
	var before Mealtime
	if err := attributevalue.Unmarshal(old, &before); err != nil {
		t.Fatalf("Unmarshal() error = %v", err)
	}
	if b, _ := json.Marshal(before); !strings.Contains(string(b), `"cookIds":[]`) {
		t.Errorf("JSON = %s, want an empty cookIds", b)
	}
}

// Help yourself is stored as a BOOL when true and no attribute when false; a
// mealtime stored before it reads back false.
func TestMealtimeHelpYourselfDynamoDB(t *testing.T) {
	marked := Mealtime{ID: "t1", At: "2027-01-01T18:00", AttendeeIDs: []string{}, HelpYourself: true}
	av, err := attributevalue.Marshal(marked)
	if err != nil {
		t.Fatalf("Marshal() error = %v", err)
	}
	if b, ok := av.(*types.AttributeValueMemberM).Value["helpYourself"].(*types.AttributeValueMemberBOOL); !ok || !b.Value {
		t.Fatalf("helpYourself attribute = %#v, want BOOL true", av)
	}
	var back Mealtime
	if err := attributevalue.Unmarshal(av, &back); err != nil || !reflect.DeepEqual(back, marked) {
		t.Errorf("round trip = %+v (%v), want %+v", back, err, marked)
	}

	av, err = attributevalue.Marshal(Mealtime{ID: "t2", At: "2027-01-01T12:00", AttendeeIDs: []string{}})
	if err != nil {
		t.Fatalf("Marshal() error = %v", err)
	}
	if _, has := av.(*types.AttributeValueMemberM).Value["helpYourself"]; has {
		t.Errorf("stored a helpYourself attribute in %#v", av)
	}

	old := &types.AttributeValueMemberM{Value: map[string]types.AttributeValue{
		"id":          &types.AttributeValueMemberS{Value: "t3"},
		"at":          &types.AttributeValueMemberS{Value: "2027-01-01T08:00"},
		"attendeeIds": &types.AttributeValueMemberL{Value: []types.AttributeValue{}},
	}}
	var before Mealtime
	if err := attributevalue.Unmarshal(old, &before); err != nil {
		t.Fatalf("Unmarshal() error = %v", err)
	}
	if b, _ := json.Marshal(before); !strings.Contains(string(b), `"helpYourself":false`) {
		t.Errorf("JSON = %s, want helpYourself false", b)
	}
}

func TestNotGettingJSON(t *testing.T) {
	n := StockChange{ID: "s4", Kind: StockChangeNotGetting, TripID: "t1", IngredientID: "i1", Versioned: versioned}
	got := jsonRoundTrip(t, n,
		`{"id":"s4","kind":"notGetting","tripId":"t1","ingredientId":"i1","version":3,"updatedAt":"2026-01-02T03:04:05.000Z","updatedBy":"sub-1"}`)
	if !reflect.DeepEqual(got, n) {
		t.Errorf("round trip = %+v, want %+v", got, n)
	}
}

func TestNotGettingDynamoDBRoundTrip(t *testing.T) {
	n := StockChange{ID: "s4", Kind: StockChangeNotGetting, TripID: "t1", IngredientID: "i1", Versioned: versioned}
	n.SetKeys("h1")
	av, err := attributevalue.MarshalMap(n)
	if err != nil {
		t.Fatalf("MarshalMap() error = %v", err)
	}
	if _, ok := av[StockTripAttribute]; !ok {
		t.Errorf("no %s attribute in %v", StockTripAttribute, av)
	}
	for _, attr := range []string{"at", "note", "quantity"} {
		if _, ok := av[attr]; ok {
			t.Errorf("not getting change has a %s attribute: %v", attr, av)
		}
	}
	var back StockChange
	if err := attributevalue.UnmarshalMap(av, &back); err != nil {
		t.Fatalf("UnmarshalMap() error = %v", err)
	}
	if !reflect.DeepEqual(back, n) {
		t.Errorf("DynamoDB round trip = %+v, want %+v", back, n)
	}
}

func TestNotGettingInputJSON(t *testing.T) {
	var in StockChangeInput
	if err := json.Unmarshal([]byte(`{"kind":"notGetting","tripId":"t1","ingredientId":"i1","version":0}`), &in); err != nil {
		t.Fatalf("Unmarshal() error = %v", err)
	}
	want := StockChangeInput{Kind: StockChangeNotGetting, TripID: "t1", IngredientID: "i1"}
	if in != want {
		t.Errorf("StockChangeInput = %+v, want %+v", in, want)
	}
}
