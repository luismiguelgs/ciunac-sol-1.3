"use client"

import * as React from "react"
import { format, getMonth, getYear, parseISO, setMonth, setYear } from "date-fns"
import { Calendar as CalendarIcon } from "lucide-react"
import { es } from "date-fns/locale";
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Control, FieldValues, Path } from "react-hook-form"

interface DatePickerProps<T extends FieldValues> {
    control: Control<T>
    name: Path<T>
    label: string
    description?: string
    startYear?: number
    endYear?: number
    disabled?: boolean
    valueFormat?: "date" | "iso-date"
    maxDate?: Date
}

export function DatePicker<T extends FieldValues>({
	control,
	name,
  disabled = false,
  valueFormat = "date",
  maxDate,
	label,
	description,
	startYear = getYear(new Date()) - 80,
	endYear = getYear(maxDate ?? new Date()),
}: DatePickerProps<T>) {
  const months = [
    "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
    "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"
  ]
  
  const years = Array.from(
    { length: endYear - startYear + 1 },
    (_, i) => startYear + i
  )

  const [currentMonth, setCurrentMonth] = React.useState<Date>(new Date())
  const [open, setOpen] = React.useState(false)

  return (
	<div className="mt-2">
    <FormField
      control={control}
      name={name}
      render={({ field }) => {
        const selectedDate = valueFormat === "iso-date"
          ? (field.value ? parseISO(field.value) : undefined)
          : field.value

        return (
        <FormItem className="flex flex-col min-h-[70px]">
          <FormLabel>{label}</FormLabel>
            <Popover
              open={open}
              onOpenChange={(v) => {
                setOpen(v)
                if (v) {
                  setCurrentMonth(selectedDate ?? maxDate ?? new Date())
                }
              }}
            >
              <PopoverTrigger asChild>
                <FormControl>
                <Button
                  ref={field.ref}
                  onBlur={field.onBlur}
                  type="button"
                  disabled={disabled}
                  variant={"outline"}
                  className={cn(
                    "w-full justify-start text-left font-normal",
                    !selectedDate && "text-muted-foreground"
                  )}
                >
                  <CalendarIcon className="mr-2 h-4 w-4" />
                  {selectedDate ? format(selectedDate, "dd/MM/yyyy") : <span>Seleccionar fecha</span>}
                </Button>
                </FormControl>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0">
                <div className="flex justify-between p-2">
                  <Select
                    onValueChange={(month) => {
                      const newDate = setMonth(currentMonth, months.indexOf(month))
                      setCurrentMonth(newDate)
                      if (valueFormat === "date") field.onChange(newDate)
                    }}
                    value={months[getMonth(currentMonth)]}
                  >
                    <SelectTrigger aria-label="Mes" className="w-[110px]">
                      <SelectValue placeholder="Mes" />
                    </SelectTrigger>
                    <SelectContent>
                      {months.map(month => (
                        <SelectItem key={month} value={month}>{month}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    onValueChange={(year) => {
                      const newDate = setYear(currentMonth, Number(year))
                      setCurrentMonth(newDate)
                      if (valueFormat === "date") field.onChange(newDate)
                    }}
                    value={getYear(currentMonth).toString()}
                  >
                    <SelectTrigger aria-label="Año" className="w-[110px]">
                      <SelectValue placeholder="Año" />
                    </SelectTrigger>
                    <SelectContent>
                      {years.map(year => (
                        <SelectItem key={year} value={year.toString()}>{year}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <Calendar
                  mode="single"
                  selected={selectedDate}
                  onSelect={(date) => {
                    if (date) setCurrentMonth(date)
                    if (valueFormat === "iso-date") {
                      field.onChange(date ? format(date, "yyyy-MM-dd") : "")
                    } else {
                      field.onChange(date)
                    }
                  }}
                  onMonthChange={setCurrentMonth}
                  month={currentMonth}
                  endMonth={maxDate}
                  disabled={maxDate ? { after: maxDate } : undefined}
                  initialFocus
				  //weekStartsOn={0}
                  locale={es}
                />

              </PopoverContent>
            </Popover>
          <FormDescription>{description}</FormDescription>
          <FormMessage />
        </FormItem>
        )
      }}
    />
	</div>
  )
}
