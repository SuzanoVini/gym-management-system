# Changelog

All notable user-visible changes to Gym Operations & Management System. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Each entry ends with its issue number.

## [Unreleased]

### Added

- Members kept current by Zen Planner's people feed: new members, contact details, active or inactive (#5)
- Cancellations record what happened and when notice was given, with an alert that walks through the ones missing details (#5)
- A cancellation undoes itself when the member keeps training after their last day, and stands again if Zen Planner drops them later (#5)

### Changed

- Plan changes and undone cancellations no longer count as members lost (#5)

### Fixed

- Cancellations that undid themselves are no longer listed, since nothing has to be done (#11)
- The same sign-up, hold, cancellation, intro or payroll quick import can't be saved twice; another sign-up for a membership someone already has asks first (#9)
- A cancellation that was deleted or given another date no longer comes back on the next import (#5)

### Removed
