# The HR Office

A working prototype of the solutions from our HROB 502 video, *The Office: rules for everyone… except him*.

The case: a manager depends on one star employee, so the rules bend for him and everyone else pays. This app shows each fix working on the cast and events from the video.

## The tools

| Tool | What it does |
| --- | --- |
| Case board | Every fix pinned on the detective's board. A pin turns green when that problem is solved in the demo data. |
| Exception log | Every bent rule, with who, why, who approved it and an end date (90 days at most). Flags when one person holds most exceptions, or when the same rule gets different answers for different people. |
| Private channel | Complaints skip the direct manager and go to an independent HR reviewer. Anonymous or confidential, with a case code to track progress and a 48-hour reply deadline. |
| Discipline ladder | Same breach, same step: private reminder, then written warning, then review with HR. A missed deliverable is recorded against the task owner. Includes correcting old decisions. |
| Fairness monitor | Reads the log and the ladder and flags anyone treated differently. Shows excused breaches and a monthly anonymous pulse. |
| Coverage and time off | Runs the 14-day test: what breaks if someone is away. Understudy readiness, the apprentice clause, and planning 14 unplugged days for sensitive roles. |
| Star cost calculator | Weighs what the star adds against what the team loses, and checks whether he qualifies for privileges. |

## Run it

It's plain HTML, CSS and JavaScript with no build step. Open `index.html` through any static server, or publish with GitHub Pages:

1. Put these files at the root of the `The-HR-Office` repository.
2. In the repository, open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, pick `main` and `/ (root)`, then **Save**.
4. After a minute the site is live at `https://<your-username>.github.io/The-HR-Office/`.

All data is demo data stored in your browser (localStorage). **Reset demo** puts it back to the start.

## Sources behind the numbers

- Great Place To Work (2024): effort rises by up to 60% when rules are seen as fair.
- Porath, Harvard Business Review (2014): people who feel respected are 55% more engaged.
- Gallup (2025): people are 3 times as likely to be engaged when leaders hold everyone accountable.
- Housman and Minor, Harvard Business School: avoiding a toxic worker saved $12,489; a top 1% superstar added $5,303.
- Panopto: 42% of role knowledge lives only in the employee's head.
- Federal Reserve SR 96-37: two consecutive weeks of leave for sensitive roles.

Icons: [Tabler Icons](https://tabler.io/icons) (MIT). Fonts: Big Shoulders Display and Public Sans (SIL Open Font License).

Team: Sherief Haroon, Ahmed Elsergani, Hisham Hussien, Youssef Ismail, Seif Alaa.
