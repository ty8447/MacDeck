{ Draws what make.js wrote into altium.txt: a circuit, a board and a project. }
Var
  Data, Log, F : TStringList;
  Dir, Base, Named : String; Planes : Integer;
  Board : IPCB_Board;
  OffX, OffY : Double;

{ The folder that make.js wrote: the first line of job.txt next to this script, or what is typed in. }
Function Folder : String;
Var Space : IWorkspace; I : Integer; P : String; Job : TStringList;
Begin
  Result := '';
  Space := GetWorkspace;
  For I := 0 To Space.DM_ProjectCount - 1 Do
  Begin
    P := Space.DM_Projects(I).DM_ProjectFullPath;
    If FileExists(ExtractFilePath(P) + 'job.txt') Then
    Begin
      Job := TStringList.Create;
      Job.LoadFromFile(ExtractFilePath(P) + 'job.txt');
      Result := Job[0];
    End;
  End;
  If Result = '' Then Result := InputBox('Mac Deck', 'Folder with altium.txt', '');
End;

Procedure Say(S : String);
Begin
  Log.Add(S);
  Log.SaveToFile(Dir + '\altium-log.txt');
End;

Procedure Split(S : String);
Var P : Integer;
Begin
  F.Clear;
  P := Pos('|', S);
  While P > 0 Do
  Begin
    F.Add(Copy(S, 1, P - 1));
    S := Copy(S, P + 1, Length(S));
    P := Pos('|', S);
  End;
  F.Add(S);
End;

{ An earlier drawing stays, under another name: Altium would add the new one to it. }
Procedure PutAside(Path, Ext : String);
Var Old : String;
Begin
  If Not FileExists(Path) Then Exit;
  Old := Copy(Path, 1, Length(Path) - Length(Ext)) + '-before' + Ext;
  If FileExists(Old) Then DeleteFile(Old);
  RenameFile(Path, Old);
End;

Function MM(I : Integer) : TCoord;
Begin
  Result := MMsToCoord(StrToFloat(F[I]));
End;

Function PX(I : Integer) : TCoord;
Begin
  Result := MMsToCoord(StrToFloat(F[I]) + OffX);
End;

Function PY(I : Integer) : TCoord;
Begin
  Result := MMsToCoord(StrToFloat(F[I]) + OffY);
End;

Function Mil(I : Integer) : TCoord;
Begin
  Result := MilsToCoord(StrToInt(F[I]));
End;

Function NetOf(Nets : TStringList; Name : String) : IPCB_Net;
Var I : Integer;
Begin
  Result := Nil;
  If Name = '' Then Exit;
  I := Nets.IndexOf(Name);
  If I >= 0 Then Result := Nets.Objects[I];
End;

Function Side(S : String) : TLayer;
Begin
  Result := eBottomLayer;
  If S = 'T' Then Result := eTopLayer;
  If S = 'TB' Then Result := eMultiLayer;
End;

Procedure SetRules;
Var
  It : IPCB_BoardIterator;
  R : IPCB_Rule;
  L : TLayer;
Begin
  It := Board.BoardIterator_Create;
  It.AddFilter_ObjectSet(MkSet(eRuleObject));
  It.AddFilter_LayerSet(AllLayers);
  It.AddFilter_Method(eProcessAll);
  R := It.FirstPCBObject;
  While R <> Nil Do
  Begin
    Try
      If R.RuleKind = eRule_Clearance Then R.Gap := MMsToCoord(0.135);
      If R.RuleKind = eRule_MaxMinWidth Then
        For L := eTopLayer To eBottomLayer Do
        Begin
          R.MinWidth(L) := MMsToCoord(0.15);
          R.MaxWidth(L) := MMsToCoord(1);
          R.FavoredWidth(L) := MMsToCoord(0.15);
        End;
      If R.RuleKind = eRule_RoutingViaStyle Then
      Begin
        R.MinWidth := MMsToCoord(0.6); R.MaxWidth := MMsToCoord(1); R.PreferedWidth := MMsToCoord(0.6);
        R.MinHoleWidth := MMsToCoord(0.3); R.MaxHoleWidth := MMsToCoord(0.6); R.PreferedHoleWidth := MMsToCoord(0.3);
      End;
      If R.RuleKind = eRule_MinimumSolderMaskSliver Then R.MinSolderMaskSliver := MMsToCoord(0.13);
      If R.RuleKind = eRule_SilkToSolderMaskClearance Then R.SilkToMaskGap := MMsToCoord(0.15);
      If R.RuleKind = eRule_SolderMaskExpansion Then R.Expansion := 0;
      If R.RuleKind = eRule_MaxMinHoleSize Then
      Begin
        R.MinLimit := MMsToCoord(0.3); R.MaxLimit := MMsToCoord(6.3);
      End;
    Except
      Say('rule not set: ' + R.Name);
    End;
    R := It.NextPCBObject;
  End;
  Board.BoardIterator_Destroy(It);
End;

Procedure Corners(Obj : IPCB_Polygon; First : Integer);
Var I, N : Integer; Seg : TPolySegment;
Begin
  N := (F.Count - First) div 2;
  Obj.PointCount := N;
  Seg := TPolySegment;
  For I := 0 To N Do
  Begin
    Seg.Kind := ePolySegmentLine;
    Seg.vx := PX(First + (I Mod N) * 2);
    Seg.vy := PY(First + (I Mod N) * 2 + 1);
    Obj.Segments[I] := Seg;
  End;
End;

Procedure Cut(Kind : Integer; Layer : TLayer);
Var R : IPCB_Region; C : IPCB_Contour; I : Integer;
Begin
  R := PCBServer.PCBObjectFactory(eRegionObject, eNoDimension, eCreate_Default);
  C := PCBServer.PCBContourFactory;
  For I := 0 To (F.Count - 1) div 2 - 1 Do C.AddPoint(PX(1 + I * 2), PY(2 + I * 2));
  R.SetOutlineContour(C);
  R.Layer := Layer;
  R.Kind := Kind;
  Board.AddPCBObject(R);
End;

Procedure Pour(Outline : String; Layer : TLayer; Net : IPCB_Net; Name : String);
Var P : IPCB_Polygon; I, N : Integer; Seg : TPolySegment; X0, Y0, X1, Y1 : TCoord;
Begin
  P := PCBServer.PCBObjectFactory(ePolyObject, eNoDimension, eCreate_Default);
  Split(Outline);
  X0 := PX(1) + MMsToCoord(0.4); Y0 := PY(2) + MMsToCoord(0.4); X1 := PX(3) - MMsToCoord(0.4); Y1 := PY(4) - MMsToCoord(0.4);
  P.PolygonType := eSignalLayerPolygon;
  P.PointCount := 4;
  Seg := TPolySegment;
  For I := 0 To 4 Do
  Begin
    Seg.Kind := ePolySegmentLine;
    N := I Mod 4;
    If (N = 0) Or (N = 3) Then Seg.vx := X0 Else Seg.vx := X1;
    If N < 2 Then Seg.vy := Y0 Else Seg.vy := Y1;
    P.Segments[I] := Seg;
  End;
  P.Layer := Layer;
  P.Net := Net;
  P.PolyHatchStyle := ePolySolid;
  P.PourOver := ePolygonPourOver_SameNet;
  P.RemoveDead := True;
  P.RemoveIslandsByArea := False;
  P.RemoveNarrowNecks := True;
  P.Name := Name;
  Board.AddPCBObject(P);
  P.Rebuild;
End;

Procedure DrawBoard(Path : String);
Var
  I, K : Integer;
  Doc : IServerDocument;
  Nets : TStringList;
  Net : IPCB_Net;
  Comp : IPCB_Component;
  Pad : IPCB_Pad;
  Track : IPCB_Track;
  Via : IPCB_Via;
  Stack : IPCB_LayerStack_V7;
  Cache : TPadCache;
  Key, Where : String;
  Skip : Boolean;
Begin
  PutAside(Path, '.PcbDoc');
  Doc := Client.OpenNewDocument('PCB', Path, Named, False);
  Client.ShowDocument(Doc);
  Board := PCBServer.GetCurrentPCBBoard;
  If Board = Nil Then Begin Say('no board'); Exit; End;
  Nets := TStringList.Create;
  PCBServer.PreProcess;
  Say('layers');
  If Planes > 0 Then
  Begin
  Stack := Board.LayerStack_V7;
  Stack.InsertInStackBelow(Stack.LayerObject_V7(eTopLayer), Stack.LayerObject_V7(eMidLayer1));
  Stack.InsertInStackBelow(Stack.LayerObject_V7(eMidLayer1), Stack.LayerObject_V7(eMidLayer2));
  Stack.LayerObject_V7(eMidLayer1).Name := 'Ground';
  Stack.LayerObject_V7(eMidLayer2).Name := '3.3 V';
  End;
  Board.XOrigin := MMsToCoord(OffX);
  Board.YOrigin := MMsToCoord(OffY);
  Try SetRules; Except Say('rules failed'); End;
  Say('objects');
  Comp := Nil; Where := ''; Skip := False;
  For I := 0 To Data.Count - 1 Do
  Begin
    If Data[I] = '' Then Continue;
    If Copy(Data[I], 1, 5) = 'SHEET' Then Break;
    Split(Data[I]);
    Key := F[0];
    Try
    If Key = 'BOARD' Then Where := Data[I]
    Else If Key = 'OUTLINE' Then
    Begin
      Corners(Board.BoardOutline, 1);
      Board.BoardOutline.Rebuild;
      Board.BoardOutline.Validate;
    End
    Else If Key = 'CUTOUT' Then Cut(eRegionKind_BoardCutout, eMultiLayer)
    Else If (Key = 'KEEPOUT') And (Planes > 0) Then Begin Cut(eRegionKind_Cutout, eMidLayer1); Cut(eRegionKind_Cutout, eMidLayer2); End
    Else If Key = 'NET' Then
    Begin
      Net := PCBServer.PCBObjectFactory(eNetObject, eNoDimension, eCreate_Default);
      Net.Name := F[1];
      Board.AddPCBObject(Net);
      Nets.AddObject(F[1], Net);
    End
    Else If Key = 'PART' Then
    Begin
      Skip := F[3] = 'HOLE';
      If Not Skip Then
      Begin
        Comp := PCBServer.PCBObjectFactory(eComponentObject, eNoDimension, eCreate_Default);
        Comp.X := PX(5); Comp.Y := PY(6);
        Comp.Layer := Side(F[4]);
        Comp.Rotation := StrToFloat(F[7]);
        Comp.Pattern := F[3];
        Comp.NameOn := False; Comp.CommentOn := False;
        Comp.Name.Text := F[1]; Comp.Comment.Text := F[2];
        Comp.SourceDesignator := F[1];
        Comp.SourceFootprintLibrary := Named;
        Comp.Height := MM(9);
      End;
    End
    Else If Key = 'PAD' Then
    Begin
      Pad := PCBServer.PCBObjectFactory(ePadObject, eNoDimension, eCreate_Default);
      Pad.Mode := ePadMode_Simple;
      Pad.X := PX(4); Pad.Y := PY(5);
      Pad.TopXSize := MM(6); Pad.TopYSize := MM(7);
      Pad.MidXSize := MM(6); Pad.MidYSize := MM(7);
      Pad.BotXSize := MM(6); Pad.BotYSize := MM(7);
      If F[8] = '1' Then K := eRounded Else K := eRectangular;
      Pad.TopShape := K; Pad.MidShape := K; Pad.BotShape := K;
      Pad.Layer := Side(F[3]);
      Pad.HoleSize := MM(10);
      If F[10] <> F[11] Then
      Begin
        Pad.HoleType := eSlotHole;
        Pad.HoleWidth := MM(11);
        Pad.HoleRotation := StrToFloat(F[12]);
      End;
      Pad.Plated := F[9] = '0';
      Pad.Name := F[1];
      If F[2] <> '' Then Pad.Net := NetOf(Nets, F[2]);
      Board.AddPCBObject(Pad);
      If Not Skip Then Comp.AddPCBObject(Pad);
    End
    Else If (Key = 'BODY') And (Not Skip) Then
    Begin
      For K := 0 To 3 Do
      Begin
        Track := PCBServer.PCBObjectFactory(eTrackObject, eNoDimension, eCreate_Default);
        If Comp.Layer = eTopLayer Then Track.Layer := eMechanical13 Else Track.Layer := eMechanical14;
        Track.Width := MMsToCoord(0.1);
        If (K = 0) Or (K = 3) Then Track.X1 := PX(1) Else Track.X1 := PX(3);
        If K < 2 Then Track.Y1 := PY(2) Else Track.Y1 := PY(4);
        If (K = 0) Or (K = 1) Then Track.X2 := PX(3) Else Track.X2 := PX(1);
        If (K = 0) Or (K = 3) Then Track.Y2 := PY(2) Else Track.Y2 := PY(4);
        Board.AddPCBObject(Track);
        Comp.AddPCBObject(Track);
      End;
    End
    Else If (Key = 'END') And (Not Skip) Then Board.AddPCBObject(Comp)
    Else If Key = 'TRACK' Then
    Begin
      Track := PCBServer.PCBObjectFactory(eTrackObject, eNoDimension, eCreate_Default);
      Track.Layer := Side(F[1]);
      Track.Width := MM(3);
      Track.X1 := PX(4); Track.Y1 := PY(5); Track.X2 := PX(6); Track.Y2 := PY(7);
      Track.Net := NetOf(Nets, F[2]);
      Board.AddPCBObject(Track);
    End
    Else If Key = 'SILK' Then
    Begin
      Track := PCBServer.PCBObjectFactory(eTrackObject, eNoDimension, eCreate_Default);
      If F[1] = 'T' Then Track.Layer := eTopOverlay Else Track.Layer := eBottomOverlay;
      Track.Width := MM(2);
      Track.X1 := PX(3); Track.Y1 := PY(4); Track.X2 := PX(5); Track.Y2 := PY(6);
      Board.AddPCBObject(Track);
    End
    Else If Key = 'VIA' Then
    Begin
      Via := PCBServer.PCBObjectFactory(eViaObject, eNoDimension, eCreate_Default);
      Via.X := PX(2); Via.Y := PY(3);
      Via.Size := MMsToCoord(0.6); Via.HoleSize := MMsToCoord(0.3);
      Cache := Via.GetState_Cache;                { covered with the board's coating }
      Cache.SolderMaskExpansionValid := eCacheManual;
      Cache.SolderMaskExpansion := -MMsToCoord(0.5);
      Via.SetState_Cache := Cache;
      Via.LowLayer := eTopLayer; Via.HighLayer := eBottomLayer;
      Via.Net := NetOf(Nets, F[1]);
      Board.AddPCBObject(Via);
    End;
    Except
      Say('failed at line ' + IntToStr(I + 1) + ': ' + Copy(Data[I], 1, 60));
    End;
  End;
  Say('planes');
  If Planes > 0 Then
  Try
    Pour(Where, eMidLayer1, NetOf(Nets, 'GND'), 'GND');
    Pour(Where, eMidLayer2, NetOf(Nets, '3V3'), '3V3');
  Except
    Say('planes failed');
  End;
  PCBServer.PostProcess;
  Board.ViewManager_FullUpdate;
  Client.SendMessage('PCB:Zoom', 'Action=All', 255, Client.CurrentView);
  Doc.DoSafeChangeFileNameAndSave(Path, '');
  Say('board saved');
End;

Procedure DrawCircuit(Path : String);
Var
  I, K : Integer;
  Doc : IServerDocument;
  Sch : ISch_Document;
  Comp : ISch_Component;
  Rect : ISch_Rectangle;
  Line : ISch_Line;
  Pin : ISch_Pin;
  Wire : ISch_Wire;
  Lab : ISch_NetLabel;
  Pow : ISch_PowerObject;
  Txt : ISch_Label;
  Model : ISch_Implementation;
  Key : String;
  On_ : Boolean;
Begin
  PutAside(Path, '.SchDoc');
  Doc := Client.OpenNewDocument('SCH', Path, Named, False);
  Client.ShowDocument(Doc);
  Sch := SchServer.GetCurrentSchDocument;
  If Sch = Nil Then Begin Say('no sheet'); Exit; End;
  SchServer.ProcessControl.PreProcess(Sch, '');
  On_ := False; Comp := Nil;
  For I := 0 To Data.Count - 1 Do
  Begin
    If Copy(Data[I], 1, 5) = 'SHEET' Then On_ := True;
    If (Not On_) Or (Data[I] = '') Then Continue;
    Split(Data[I]);
    Key := F[0];
    Try
    If Key = 'SHEET' Then
    Begin
      Sch.UseCustomSheet := True;
      Sch.CustomX := Mil(1); Sch.CustomY := Mil(2);
      Sch.TitleBlockOn := False;
      Sch.UpdateDocumentProperties;
    End
    Else If Key = 'STEXT' Then
    Begin
      Txt := SchServer.SchObjectFactory(eLabel, eCreate_GlobalCopy);
      Txt.Location := Point(Mil(1), Mil(2));
      Txt.Text := F[3];
      Txt.FontId := SchServer.FontManager.GetFontID(14, 0, False, False, True, False, 'Arial');
      Sch.RegisterSchObjectInContainer(Txt);
    End
    Else If Key = 'SFRAME' Then
      For K := 0 To 3 Do
      Begin
        Line := SchServer.SchObjectFactory(eLine, eCreate_GlobalCopy);
        If K = 0 Then Begin Line.Location := Point(Mil(1), Mil(2)); Line.Corner := Point(Mil(3), Mil(2)); End;
        If K = 1 Then Begin Line.Location := Point(Mil(3), Mil(2)); Line.Corner := Point(Mil(3), Mil(4)); End;
        If K = 2 Then Begin Line.Location := Point(Mil(3), Mil(4)); Line.Corner := Point(Mil(1), Mil(4)); End;
        If K = 3 Then Begin Line.Location := Point(Mil(1), Mil(4)); Line.Corner := Point(Mil(1), Mil(2)); End;
        Line.LineWidth := eSmall; Line.Color := $C0B8B0;
        Sch.RegisterSchObjectInContainer(Line);
      End
    Else If Key = 'SWIRE' Then
    Begin
      Wire := SchServer.SchObjectFactory(eWire, eCreate_GlobalCopy);
      Wire.Location := Point(Mil(1), Mil(2));
      Wire.InsertVertex := 1; Wire.SetState_Vertex(1, Point(Mil(1), Mil(2)));
      Wire.InsertVertex := 2; Wire.SetState_Vertex(2, Point(Mil(3), Mil(4)));
      Sch.RegisterSchObjectInContainer(Wire);
    End
    Else If Key = 'SNET' Then
    Begin
      Lab := SchServer.SchObjectFactory(eNetLabel, eCreate_GlobalCopy);
      Lab.Location := Point(Mil(1), Mil(2));
      Lab.Text := F[3];
      Sch.RegisterSchObjectInContainer(Lab);
    End
    Else If Key = 'SPOWER' Then
    Begin
      Pow := SchServer.SchObjectFactory(ePowerObject, eCreate_GlobalCopy);
      Pow.Location := Point(Mil(1), Mil(2));
      Pow.Text := F[3];
      If F[3] = 'GND' Then Pow.Style := ePowerGndPower Else Pow.Style := ePowerBar;
      Pow.ShowNetName := F[3] <> 'GND';
      Pow.Orientation := StrToInt(F[4]) div 90;
      Sch.RegisterSchObjectInContainer(Pow);
    End
    Else If Key = 'SPART' Then
    Begin
      Comp := SchServer.SchObjectFactory(eSchComponent, eCreate_GlobalCopy);
      Comp.CurrentPartID := 1; Comp.DisplayMode := 0;
      Comp.LibReference := F[2];
      Comp.Location := Point(Mil(4), Mil(5));
      Comp.Designator.Text := F[1];
      Comp.Designator.Location := Point(Mil(6), Mil(7));
      Comp.Comment.Text := F[2];
      Comp.Comment.Location := Point(Mil(8), Mil(9));
      Comp.Comment.IsHidden := False;
      Comp.ComponentDescription := F[2];
      Model := Comp.AddSchImplementation;
      Model.ClearAllDatafileLinks;
      Model.ModelName := F[3];
      Model.ModelType := 'PCBLIB';
      Model.IsCurrent := True;
    End
    Else If Key = 'SRECT' Then
    Begin
      Rect := SchServer.SchObjectFactory(eRectangle, eCreate_GlobalCopy);
      Rect.Location := Point(Mil(1), Mil(4)); Rect.Corner := Point(Mil(3), Mil(2));
      Rect.LineWidth := eSmall; Rect.IsSolid := F[5] = '1'; Rect.AreaColor := $B0FFFF; Rect.Color := $000080;
      Rect.OwnerPartId := 1; Rect.OwnerPartDisplayMode := 0;
      Comp.AddSchObject(Rect);
    End
    Else If Key = 'SLINE' Then
    Begin
      Line := SchServer.SchObjectFactory(eLine, eCreate_GlobalCopy);
      Line.Location := Point(Mil(1), Mil(2)); Line.Corner := Point(Mil(3), Mil(4));
      Line.LineWidth := eSmall; Line.Color := $800000;
      Line.OwnerPartId := 1; Line.OwnerPartDisplayMode := 0;
      Comp.AddSchObject(Line);
    End
    Else If Key = 'SPIN' Then
    Begin
      Pin := SchServer.SchObjectFactory(ePin, eCreate_GlobalCopy);
      Pin.Location := Point(Mil(3), Mil(4));
      Pin.Orientation := StrToInt(F[5]) div 90;
      Pin.PinLength := Mil(6);
      Pin.Designator := F[1]; Pin.Name := F[2];
      Pin.Electrical := eElectricPassive;
      Pin.ShowName := F[7] = '0'; Pin.ShowDesignator := F[7] = '0';
      Pin.OwnerPartId := 1; Pin.OwnerPartDisplayMode := 0;
      Comp.AddSchObject(Pin);
    End
    Else If Key = 'SEND' Then Sch.RegisterSchObjectInContainer(Comp);
    Except
      Say('failed at line ' + IntToStr(I + 1) + ': ' + Copy(Data[I], 1, 60));
    End;
  End;
  SchServer.ProcessControl.PostProcess(Sch, '');
  Sch.GraphicallyInvalidate;
  Doc.DoSafeChangeFileNameAndSave(Path, '');
  Say('circuit saved');
End;

Procedure Run;
Begin
  Log := TStringList.Create; F := TStringList.Create; Data := TStringList.Create;
  Dir := Folder;
  If Dir = '' Then Exit;
  OffX := 50; OffY := 50;
  Say('start ' + DateTimeToStr(Now));
  Data.LoadFromFile(Dir + '\altium.txt');
  { the second line has the name of the board and how many planes it has }
  Split(Data[1]); Named := F[1]; Planes := StrToInt(F[2]);
  Try DrawCircuit(Dir + '\' + Named + '.SchDoc'); Except Say('circuit failed'); End;
  Try DrawBoard(Dir + '\' + Named + '.PcbDoc'); Except Say('board failed'); End;
  Say('end ' + DateTimeToStr(Now));
End;
