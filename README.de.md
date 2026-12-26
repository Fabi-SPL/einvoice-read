# einvoice-read

Wir lesen deutsche E-Rechnungen mit einfachem Code: XRechnung in UBL oder CII sowie ZUGFeRD- und Factur-X-PDFs mit der CII-Rechnung im Anhang. Kein Modell, keine XML-Bibliothek, keine PDF-Bibliothek, nichts zu installieren. Sie brauchen Node 18 oder neuer.

English: [README.md](README.md)

## So starten Sie es

```
git clone https://github.com/Fabi-SPL/einvoice-read
cd einvoice-read
node run.mjs
```

Der Befehl lädt zwei öffentliche Sätze von Testrechnungen, jeweils auf einem festen Stand, prüft jede Datei an ihrem SHA-256, liest sie und vergleicht jede Zahl und jeden Wert mit unseren:

- 72 XRechnung-Dateien der KoSIT-Testsuite (XML).
- 131 Dateien des ZUGFeRD-Korpus: 104 ZUGFeRD- oder Factur-X-PDFs aus sechs Ordnern des Korpus, eine gewöhnliche PDF-Rechnung ohne XML und die 26 XML-Dateien, die der Korpus neben 26 der PDFs veröffentlicht.

Ihre eigenen Dateien lesen Sie mit `node einvoice-read.mjs <Ordner> out.json`: Das liest jede `.xml` und jede `.pdf` im Ordner.

## Was Sie sehen sollten

Am Ende steht `SAME: every count and every value is the one we published`, und der Befehl endet mit dem Code 0. Für die PDFs lauten die wichtigsten Zeilen:

```
pdf                  105                same
pdfWithInvoice       104                same
pdfWithoutInvoice    1                  same
pairsSameXml         22                 same
pairsSameValues      22                 same
sha256OfValues       77095b43e218c711   same
```

Neun Felder je Rechnung: Nummer, Rechnungsdatum, Verkäufer, Käufer, Währung, Netto, Steuer, Brutto und Zahlbetrag. Für jede Datei prüft das Skript außerdem, dass Netto plus Steuer das Brutto ergibt. Eine PDF-Zeile nennt zusätzlich den Anhang, aus dem die Rechnung stammt, alle Anhänge der PDF, das Profil (zum Beispiel `urn:cen.eu:en16931:2017`) und den SHA-256 des entnommenen XML. Eine PDF ohne Rechnung bekommt eine Zeile mit dem Grund.

## Wie eine PDF gelesen wird

Eine ZUGFeRD-2- oder Factur-X-PDF trägt die Rechnung als Anhang mit dem Namen `factur-x.xml`, `zugferd-invoice.xml` oder `xrechnung.xml`. `pdf.mjs` findet die Anhänge, auch die in komprimierten Objektströmen, entpackt den mit diesem Namen (Flate, mit Nodes eigenem zlib) und liest ihn nur, wenn sein erstes Element `CrossIndustryInvoice` heißt. Eine verschlüsselte PDF, eine ZUGFeRD-1.0-Rechnung und ein Anhang mit einem anderen Filter werden gemeldet, nicht erraten.

Eine Datei über 64 MB und eine PDF, deren gepackte Ströme auf mehr als 16 MB in einem Strom oder 64 MB insgesamt entpacken, werden gemeldet und nicht gelesen. Dasselbe gilt für eine Datei, die das Skript länger als 20 Sekunden beschäftigt oder mehr als 512 MB JavaScript-Speicher braucht. Der größte Strom, den das Skript in den 105 Beispiel-PDFs öffnet, entpackt auf 1,3 MB. Eine Datei, die sich nicht lesen lässt, wird eine Zeile mit ihrem Grund, und die Dateien danach werden weiter gelesen: Das Lesen übernimmt ein zweiter Prozess, deshalb kann eine schlechte Datei nur ihn beenden und nicht den ganzen Lauf. `node test-guard.mjs` legt sechs schlechte Dateien vor eine gute Rechnung und prüft jede Zeile.

## Stimmen die Werte, oder sind sie nur gefüllt?

- Für die PDFs haben wir die Anhänge ein zweites Mal mit pypdf 5.1.0 entnommen, einer eigenen PDF-Bibliothek, und das erste Element mit dem XML-Parser von Python bestimmt: dieselben Rechnungsbytes in 104 von 104 PDFs, und keine Rechnung in der gewöhnlichen PDF.
- Für 26 PDFs veröffentlicht der Korpus das XML daneben. In 22 Fällen ist es die Rechnung aus der PDF: derselbe Text, sobald die Zeilenenden angeglichen sind, und dieselben neun Werte. Die übrigen 4 (`XRECHNUNG_*`) sind eine spätere Fassung derselben Rechnung, XRechnung 3.0 von 2024 statt XRechnung 2.1 von 2018 in der PDF, deshalb weicht das Rechnungsdatum ab. Wir veröffentlichen 22 von 26, so wie es ist.
- Beim Lesen des Korpus fiel ein Fehler unserer ersten Fassung auf: Sie entschied zwischen CII und UBL anhand der ersten 2.000 Zeichen, und die offiziellen ZUGFeRD-Beispiele beginnen mit einem längeren Lizenzkommentar. Jetzt entscheidet das erste Element. Die Ergebnisse der XRechnung-Dateien haben sich dadurch nicht geändert.
- Ein Wert zählt nur an seiner Stelle in der Rechnung. Unsere früheren Fassungen nahmen das erste Element mit dem passenden Namen. Stand ein alter Betrag in einem Kommentar vor dem richtigen, lasen sie den alten: 305,37 statt 1305,37. Jetzt gilt nichts mehr als Wert, was in einem Kommentar, einer Erweiterung oder einem fremden Block steht. Eine Datei mit Formfehlern, mit eigenem DOCTYPE oder mit zwei Gesamtbeträgen wird mit dem Grund gemeldet und nicht gelesen. `node test-hidden.mjs` baut dafür 20 Dateien aus zwei KoSIT-Beispielen und prüft jede.

## Was es nicht zeigt

- Es sind Testdateien und Beispiele, nicht der Posteingang eines Unternehmens.
- ZUGFeRD-1.0-PDFs werden erkannt und gemeldet, nicht gelesen. Scans, Fotos und PDFs ohne XML-Anhang liegen außerhalb.
- 11 der PDFs nutzen die Profile MINIMUM oder BASIC WL. Sie enthalten keine Rechnungspositionen; wir zählen sie gesondert.
- Das Skript liest die Felder. Es prüft eine Rechnung nicht gegen die Regeln des Standards. Dafür veröffentlicht die KoSIT einen Validator: https://github.com/itplr-kosit/validator
- Es ist keine Buchhaltungssoftware.

## An Ihre Buchhaltung anbinden

Dieses Skript liest E-Rechnungen, es bucht sie nicht. Den Teil darum herum bauen wir für Unternehmen, auf ihren eigenen Systemen:

- Eingang: vom Postfach, in dem Ihre Rechnungen ankommen, bis in die Buchhaltung oder das ERP, das Sie führen. Dieser Leser sitzt in der Mitte, und was die Strecke nicht lesen kann, etwa einen Scan, setzt sie mit dem Grund auf eine Liste für einen Menschen.
- Ausgang: von dem System, in dem Ihre Rechnungen entstehen, zu einer XRechnung oder ZUGFeRD-Rechnung. Lag Ihr Umsatz 2026 über 800.000 Euro, stellen Sie Rechnungen an andere Unternehmen in Deutschland für Umsätze ab dem 1. Januar 2027 als E-Rechnung aus, mit Ausnahmen, die Ihre Steuerberatung für Ihren Fall kennt. Für den Ausgang ist unser öffentlicher Code einvoice-write: https://github.com/Fabi-SPL/einvoice-write

Das Angebot ist neu. Schreiben Sie an hello@keled.de, welche Buchhaltungs- oder Rechnungssoftware Sie nutzen und wie viele Rechnungen im Monat ein- und ausgehen. Mehr über uns: https://keled.de

## Die Testdateien

Die XRechnung-Dateien gehören der KoSIT (Koordinierungsstelle für IT-Standards) und stehen unter Apache-2.0 auf https://github.com/itplr-kosit/xrechnung-testsuite. Die PDFs und ihr XML stammen aus dem ZUGFeRD-Korpus, Apache-2.0, auf https://github.com/ZUGFeRD/corpus. Alle werden beim Start des Befehls geladen. Keine davon liegt in diesem Repository.

## Lizenz

Apache-2.0 für unseren Code, siehe `LICENSE`.

Keled · Software- und KI-Engineering
