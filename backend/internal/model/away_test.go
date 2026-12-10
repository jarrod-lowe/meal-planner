package model

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/aws/aws-sdk-go-v2/feature/dynamodb/attributevalue"
)

func TestAttendeeAwayDatesJSON(t *testing.T) {
	a := Attendee{ID: "a1", Name: "Sam", AwayDates: []DateRange{{From: "2026-12-16", To: "2026-12-17"}}, Versioned: versioned}
	a.SetKeys("h1")
	got := jsonRoundTrip(t, a,
		`{"id":"a1","name":"Sam","awayDates":[{"from":"2026-12-16","to":"2026-12-17"}],"dietaryNeeds":[],"note":"","version":3,"updatedAt":"2026-01-02T03:04:05.000Z","updatedBy":"sub-1"}`)
	a.StorageKeys = StorageKeys{}
	a.DietaryNeeds = []DietaryNeed{} // none is written as an empty list
	if !reflect.DeepEqual(got, a) {
		t.Errorf("round trip = %+v, want %+v", got, a)
	}
}

func TestAttendeeInputAwayDatesJSON(t *testing.T) {
	var in AttendeeInput
	if err := json.Unmarshal([]byte(`{"name":"Sam","awayDates":[{"from":"2026-12-16","to":"2026-12-16"}],"version":1}`), &in); err != nil {
		t.Fatal(err)
	}
	if len(in.AwayDates) != 1 || in.AwayDates[0].From != "2026-12-16" {
		t.Errorf("AttendeeInput = %+v", in)
	}
}

// An attendee stored before away dates existed has no awayDates attribute:
// it reads back with none, and writes them as an empty list in JSON.
func TestAttendeeWithoutAwayDatesInDynamoDB(t *testing.T) {
	old := Attendee{ID: "a1", Name: "Sam", Versioned: versioned}
	old.SetKeys("h1")
	av, err := attributevalue.MarshalMap(old)
	if err != nil {
		t.Fatal(err)
	}
	delete(av, "awayDates")
	var back Attendee
	if err := attributevalue.UnmarshalMap(av, &back); err != nil {
		t.Fatal(err)
	}
	b, _ := json.Marshal(back)
	if !strings.Contains(string(b), `"awayDates":[]`) {
		t.Errorf("JSON = %s", b)
	}
}

func TestAttendeeAwayDatesDynamoDBRoundTrip(t *testing.T) {
	a := Attendee{ID: "a1", Name: "Sam", AwayDates: []DateRange{{From: "2026-12-16", To: "2026-12-18"}}, Versioned: versioned}
	a.SetKeys("h1")
	av, err := attributevalue.MarshalMap(a)
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := av["awayDates"]; !ok {
		t.Fatalf("no awayDates attribute in %v", av)
	}
	var back Attendee
	if err := attributevalue.UnmarshalMap(av, &back); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(back.AwayDates, a.AwayDates) {
		t.Errorf("awayDates = %+v, want %+v", back.AwayDates, a.AwayDates)
	}
}
