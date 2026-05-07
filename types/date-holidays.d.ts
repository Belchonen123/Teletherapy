declare module "date-holidays" {
  export default class Holidays {
    constructor(country: string);
    isHoliday(date: string | Date): false | unknown | unknown[];
  }
}

