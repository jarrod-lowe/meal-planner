package model

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/aws/aws-sdk-go-v2/feature/dynamodb/attributevalue"
)

func TestDietaryNeedsAreTheFixedList(t *testing.T) {
	want := []DietaryNeed{"vegetarian", "lactose-intolerant"}
	if !reflect.DeepEqual(DietaryNeeds, want) {
		t.Errorf("DietaryNeeds = %v, want %v", DietaryNeeds, want)
	}
}

func TestAttendeeDietaryNeedsJSON(t *testing.T) {
	a := Attendee{ID: "a1", Name: "Sam", AwayDates: []DateRange{}, DietaryNeeds: []DietaryNeed{DietaryNeedVegetarian}, Versioned: versioned}
	a.SetKeys("h1")
	got := jsonRoundTrip(t, a,
		`{"id":"a1","name":"Sam","awayDates":[],"dietaryNeeds":["vegetarian"],"version":3,"updatedAt":"2026-01-02T03:04:05.000Z","updatedBy":"sub-1"}`)
	a.StorageKeys = StorageKeys{}
	if !reflect.DeepEqual(got, a) {
		t.Errorf("round trip = %+v, want %+v", got, a)
	}
}

func TestAttendeeInputDietaryNeedsJSON(t *testing.T) {
	var in AttendeeInput
	if err := json.Unmarshal([]byte(`{"name":"Sam","dietaryNeeds":["lactose-intolerant"],"version":1}`), &in); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(in.DietaryNeeds, []DietaryNeed{DietaryNeedLactoseIntolerant}) {
		t.Errorf("AttendeeInput = %+v", in)
	}
}

// An attendee stored before dietary needs existed has no dietaryNeeds
// attribute: it reads back with none, and writes them as an empty list in
// JSON.
func TestAttendeeWithoutDietaryNeedsInDynamoDB(t *testing.T) {
	old := Attendee{ID: "a1", Name: "Sam", Versioned: versioned}
	old.SetKeys("h1")
	av, err := attributevalue.MarshalMap(old)
	if err != nil {
		t.Fatal(err)
	}
	delete(av, "dietaryNeeds")
	var back Attendee
	if err := attributevalue.UnmarshalMap(av, &back); err != nil {
		t.Fatal(err)
	}
	b, _ := json.Marshal(back)
	if !strings.Contains(string(b), `"dietaryNeeds":[]`) {
		t.Errorf("JSON = %s", b)
	}
}

func TestAttendeeDietaryNeedsDynamoDBRoundTrip(t *testing.T) {
	a := Attendee{ID: "a1", Name: "Sam", DietaryNeeds: []DietaryNeed{DietaryNeedVegetarian, DietaryNeedLactoseIntolerant}, Versioned: versioned}
	a.SetKeys("h1")
	av, err := attributevalue.MarshalMap(a)
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := av["dietaryNeeds"]; !ok {
		t.Fatalf("no dietaryNeeds attribute in %v", av)
	}
	var back Attendee
	if err := attributevalue.UnmarshalMap(av, &back); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(back.DietaryNeeds, a.DietaryNeeds) {
		t.Errorf("dietaryNeeds = %+v, want %+v", back.DietaryNeeds, a.DietaryNeeds)
	}
}
