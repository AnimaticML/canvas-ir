export const grade = (score: number): string => {
  if (score > 90) {
    return "a";
  } else if (score > 80) {
    return "b";
  } else if (score > 70) {
    return "c";
  } else if (score > 60) {
    return "d";
  } else if (score > 50) {
    return "e";
  } else if (score > 40) {
    return "f";
  } else if (score > 30) {
    return "g";
  } else if (score > 20) {
    return "h";
  }
  return "i";
};
