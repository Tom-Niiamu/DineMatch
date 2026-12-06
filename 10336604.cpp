#include <iostream>
#include <string>
using namespace std;

int main()
{
    string studentName;
    int score;

    cout << "Enter name of a student: ";
    getline(cin, studentName);

    cout << "Enter score of the student: ";
    cin >> score;

    if (score < 0 || score > 100)
    {
        cout << "\nThe score is not 0-100" << endl;
    }
    else
    {
        cout << "\nNAME: " << studentName << endl;

        if (score >= 80)
        {
            cout << "GRADE: A" << endl;
            cout << "REMARKS: Excellent" << endl;
        }
        else if (score >= 70)
        {
            cout << "GRADE: B" << endl;
            cout << "REMARKS: Very Good" << endl;
        }
        else if (score >= 60)
        {
            cout << "GRADE: C" << endl;
            cout << "REMARKS: Good" << endl;
        }
        else if (score >= 50)
        {
            cout << "GRADE: D" << endl;
            cout << "REMARKS: Average" << endl;
        }
        else
        {
            cout << "GRADE: F" << endl;
            cout << "REMARKS: Fail" << endl;
        }
    }

    return 0;
}