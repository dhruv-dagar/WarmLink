permit (
  principal is User,
  action in [Action::"confirm", Action::"updateCapacity", Action::"closeShelter",
             Action::"extendHold", Action::"shelterActivity"],
  resource is Shelter
) when {
  principal.role == "operator" && principal.site == resource.site
};

permit (
  principal is User,
  action in [Action::"viewAnalytics", Action::"runSimulation"],
  resource == Network::"delhi"
) when {
  principal.role == "coordinator"
};
