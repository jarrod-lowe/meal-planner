package model

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/aws/aws-sdk-go-v2/feature/dynamodb/attributevalue"
)

func TestAttendeeInitialsJSON(t *testing.T) {
	a := Attendee{ID: "a1", Name: "Sam", Initials: "sj", AwayDates: []DateRange{}, DietaryNeeds: []DietaryNeed{}, Versioned: versioned}
	a.SetKeys("h1")
	got := jsonRoundTrip(t, a,
		`{"id":"a1","name":"Sam","initials":"sj","awayDates":[],"dietaryNeeds":[],"note":"","version":3,"updatedAt":"2026-01-02T03:04:05.000Z","updatedBy":"sub-1"}`)
	a.StorageKeys = StorageKeys{}
	if !reflect.DeepEqual(got, a) {
		t.Errorf("round trip = %+v, want %+v", got, a)
	}
}

// No custom initials means automatic ones: the field is left out.
func TestAttendeeWithoutInitialsJSON(t *testing.T) {
	b, err := json.Marshal(Attendee{ID: "a1", Name: "Sam", Versioned: versioned})
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(b), "initials") {
		t.Errorf("JSON = %s, want no initials", b)
	}
}

func TestAttendeeInputInitialsJSON(t *testing.T) {
	var in AttendeeInput
	if err := json.Unmarshal([]byte(`{"name":"Sam","initials":"SJ","version":1}`), &in); err != nil {
		t.Fatal(err)
	}
	if in.Initials != "SJ" {
		t.Errorf("AttendeeInput = %+v", in)
	}
}

func TestAttendeeInitialsDynamoDBRoundTrip(t *testing.T) {
	a := Attendee{ID: "a1", Name: "Sam", Initials: "李", Versioned: versioned}
	a.SetKeys("h1")
	av, err := attributevalue.MarshalMap(a)
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := av["initials"]; !ok {
		t.Fatalf("no initials attribute in %v", av)
	}
	var back Attendee
	if err := attributevalue.UnmarshalMap(av, &back); err != nil {
		t.Fatal(err)
	}
	if back.Initials != "李" {
		t.Errorf("initials = %q, want 李", back.Initials)
	}
}

// An attendee without custom initials has no initials attribute, and one
// stored before initials existed reads back without them.
func TestAttendeeWithoutInitialsInDynamoDB(t *testing.T) {
	a := Attendee{ID: "a1", Name: "Sam", Versioned: versioned}
	a.SetKeys("h1")
	av, err := attributevalue.MarshalMap(a)
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := av["initials"]; ok {
		t.Errorf("initials attribute in %v, want none", av)
	}
	var back Attendee
	if err := attributevalue.UnmarshalMap(av, &back); err != nil {
		t.Fatal(err)
	}
	if back.Initials != "" {
		t.Errorf("initials = %q, want none", back.Initials)
	}
}
