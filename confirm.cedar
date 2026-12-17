permit (
  principal is User,
  action == Action::"confirm",
  resource is Shelter
) when {
  principal.role == "operator" && principal.site == resource.site
};
